"""
Warqly HTTP API.

Flow for a server-side tool:
  POST   /tasks                     → create a task for a tool, get its id
  POST   /tasks/{id}/files          → upload input file(s)
  POST   /tasks/{id}/process        → start processing with options
  GET    /tasks/{id}                → poll status
  GET    /tasks/{id}/download       → fetch the result
  DELETE /tasks/{id}                → delete everything now (otherwise automatic after RETENTION_MINUTES)

Task ids are random UUIDs and act as the access key; no account is needed.
"""
from __future__ import annotations

import asyncio
import contextlib
import hmac
import logging
from datetime import timedelta
from pathlib import Path
from urllib.parse import quote

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from .cleanup import delete_expired, delete_task
from .config import settings
from .db import SessionLocal, Task, TaskFile, TaskStatus, init_db, utcnow
from .processing import enqueue
from .storage import get_storage
from .tools import TOOLS

MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".zip": "application/zip",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".md": "text/markdown; charset=utf-8",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()

    async def cleanup_loop():
        while True:
            await asyncio.to_thread(delete_expired)
            await asyncio.sleep(60)

    # With Celery, the worker's beat schedule does the cleanup instead.
    job = None if settings.redis_url else asyncio.create_task(cleanup_loop())
    yield
    if job:
        job.cancel()


app = FastAPI(title="Warqly API", version="0.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
    expose_headers=["Content-Disposition"],
)


class AccessKey:
    """Lets a request through only when its path starts with the secret key, which it then removes."""

    def __init__(self, app, key: str):
        self.app, self.prefix = app, f"/{key}/"

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            head, path = scope["path"][:len(self.prefix)], scope["path"][len(self.prefix) - 1:]
            if not hmac.compare_digest(head.encode(), self.prefix.encode()):
                return await Response(status_code=403)(scope, receive, send)
            scope = {**scope, "path": path, "raw_path": path.encode()}
        await self.app(scope, receive, send)


if settings.access_key:
    app.add_middleware(AccessKey, key=settings.access_key)  # added last = runs first


def get_db():
    with SessionLocal() as db:
        yield db


def load_task(task_id: str, db: Session) -> Task:
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(404, "taskNotFound")
    return task


# ----------------------------------------------------------------- schemas --

class ToolInfo(BaseModel):
    available: bool
    extensions: list[str]
    max_files: int
    max_mb: int


class CreateTask(BaseModel):
    tool: str


class TaskOut(BaseModel):
    id: str
    tool: str
    status: TaskStatus
    error: str | None
    files: list[str]
    input_size: int
    output_name: str | None
    output_size: int | None
    expires_at: str

    @classmethod
    def of(cls, t: Task) -> TaskOut:
        return cls(
            id=t.id, tool=t.tool, status=t.status, error=t.error,
            files=[f.original_name for f in t.files], input_size=t.input_size,
            output_name=t.output_name, output_size=t.output_size,
            expires_at=t.expires_at.isoformat() + "Z",
        )


# ------------------------------------------------------------------ routes --

@app.get("/health")
def health() -> dict:
    """Which tools can run on this machine (e.g. LibreOffice may be missing)."""
    return {
        "ok": True,
        "tools": {
            slug: ToolInfo(available=t.is_available(), extensions=list(t.extensions),
                           max_files=t.max_files, max_mb=settings.max_mb or t.max_mb)
            for slug, t in TOOLS.items()
        },
    }


@app.post("/tasks", status_code=201)
def create_task(body: CreateTask, db: Session = Depends(get_db)) -> TaskOut:
    tool = TOOLS.get(body.tool)
    if tool is None:
        raise HTTPException(404, "unknownTool")
    if not tool.is_available():
        raise HTTPException(503, "toolUnavailable")
    task = Task(tool=tool.slug, expires_at=utcnow() + timedelta(minutes=settings.retention_minutes))
    db.add(task)
    db.commit()
    return TaskOut.of(task)


@app.post("/tasks/{task_id}/files")
def upload_files(task_id: str, files: list[UploadFile] = File(...), db: Session = Depends(get_db)) -> TaskOut:
    task = load_task(task_id, db)
    if task.status != TaskStatus.created:
        raise HTTPException(409, "alreadyStarted")
    tool = TOOLS[task.tool]
    if len(task.files) + len(files) > tool.max_files:
        raise HTTPException(400, "tooManyFiles")

    storage = get_storage()
    for upload in files:
        name = Path(upload.filename or "file").name
        ext = Path(name).suffix.lower()
        if ext not in tool.extensions:
            raise HTTPException(400, "wrongType")
        size = upload.size or 0
        if size > (settings.max_mb or tool.max_mb) * 1024 * 1024:
            raise HTTPException(413, "tooLarge")
        if ext == ".pdf" and b"%PDF-" not in upload.file.read(1024):  # a cheap content check; some programs write a line before it
            raise HTTPException(400, "wrongType")
        upload.file.seek(0)

        position = len(task.files)
        key = f"{task.id}/in-{position}{ext}"
        storage.save(key, upload.file)
        task.files.append(TaskFile(position=position, storage_key=key, original_name=name, size_bytes=size))
    db.commit()
    return TaskOut.of(task)


@app.post("/tasks/{task_id}/process", status_code=202)
def process(task_id: str, options: dict | None = None, db: Session = Depends(get_db)) -> TaskOut:
    task = load_task(task_id, db)
    if task.status != TaskStatus.created:
        raise HTTPException(409, "alreadyStarted")
    if not task.files:
        raise HTTPException(400, "noFiles")
    try:
        validated = TOOLS[task.tool].options.model_validate(options or {})
    except ValidationError as exc:
        raise HTTPException(422, "invalidOptions") from exc

    task.status = TaskStatus.queued
    db.commit()
    enqueue(task.id, validated.model_dump())  # never saved: they can hold a password
    return TaskOut.of(task)


@app.get("/tasks/{task_id}")
def get_task(task_id: str, db: Session = Depends(get_db)) -> TaskOut:
    return TaskOut.of(load_task(task_id, db))


@app.get("/tasks/{task_id}/download")
def download(task_id: str, db: Session = Depends(get_db)):
    task = load_task(task_id, db)
    if task.status != TaskStatus.done or not task.output_name:
        raise HTTPException(409, "notReady")
    suffix = Path(task.output_name).suffix
    media = MEDIA_TYPES.get(suffix, "application/octet-stream")
    # RFC 5987 encoding keeps Arabic file names intact.
    disposition = f"attachment; filename=\"result{suffix}\"; filename*=UTF-8''{quote(task.output_name)}"
    stream = get_storage().open(f"{task.id}/out{suffix}")
    return StreamingResponse(stream, media_type=media, headers={"Content-Disposition": disposition})


@app.delete("/tasks/{task_id}", status_code=204, response_class=Response)
def delete(task_id: str, db: Session = Depends(get_db)) -> Response:
    delete_task(db, load_task(task_id, db))
    db.commit()
    return Response(status_code=204)
