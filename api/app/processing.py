"""
Runs one task end to end: fetch inputs → run the tool → store the output.

`process_task` is called either by an in-process thread pool (lite mode) or by
a Celery worker (Docker / production). It never raises: every outcome is
written to the task row so the client can poll for it.
"""
from __future__ import annotations

import logging
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path

from sqlalchemy import select

from .config import settings
from .db import SessionLocal, Task, TaskStatus, utcnow
from .storage import get_storage
from .tools import TOOLS, ToolUserError

log = logging.getLogger("warqly.processing")


def _bundle(outputs: list[Path], workdir: Path, tool: str) -> Path:
    if len(outputs) == 1:
        return outputs[0]
    archive = workdir / f"{tool}.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in outputs:
            zf.write(path, arcname=path.name)
    return archive


def _cancelled(db, task_id: str) -> bool:
    """The user deleted the task while it ran. shortcut: the tool still finishes its work first; kill it if that ever hurts."""
    with db.no_autoflush:
        return db.scalar(select(Task.id).where(Task.id == task_id)) is None


def process_task(task_id: str, options: dict) -> None:
    storage = get_storage()
    with SessionLocal() as db:
        task = db.get(Task, task_id)
        if task is None or task.status != TaskStatus.queued:
            return
        task.status = TaskStatus.processing
        db.commit()

        tool = TOOLS[task.tool]
        try:
            # Named after its task, for cleanup.py: a file some program still holds must not fail a finished job.
            with tempfile.TemporaryDirectory(prefix=f"warqly-job-{task_id[:8]}-", ignore_cleanup_errors=True) as tmp:
                workdir = Path(tmp)
                inputs, taken = [], set()
                for f in task.files:
                    # Keep the user's base name (for output naming) but our own safe extension.
                    safe_stem = Path(f.original_name).stem.replace("/", "_").replace("\\", "_")[:80] or "file"
                    if safe_stem.lower() in taken:  # the same name from two folders: one result must not replace the other
                        safe_stem += f" ({f.position + 1})"
                    taken.add(safe_stem.lower())
                    local = workdir / "in" / f"{f.position}" / f"{safe_stem}{Path(f.storage_key).suffix}"
                    local.parent.mkdir(parents=True)
                    storage.download_to(f.storage_key, local)
                    inputs.append(local)

                opts = tool.options.model_validate(options)
                result = _bundle(tool.run(inputs, workdir, opts), workdir, tool.slug)

                if _cancelled(db, task_id):
                    return
                storage.upload_from(f"{task.id}/out{result.suffix}", result)
                task.output_name = result.name
                task.output_size = result.stat().st_size
                task.status = TaskStatus.done
        except ToolUserError as exc:
            task.status, task.error = TaskStatus.failed, exc.code
        except Exception:
            log.exception("task %s failed", task_id)
            task.status, task.error = TaskStatus.failed, "unknown"
        if _cancelled(db, task_id):
            return
        task.finished_at = utcnow()
        task.expires_at = task.finished_at + timedelta(minutes=settings.retention_minutes)
        db.commit()


# ------------------------------------------------------------------ queue --

_pool: ThreadPoolExecutor | None = None


def enqueue(task_id: str, options: dict) -> None:
    """Sends the task to Celery when REDIS_URL is set, otherwise to a local thread pool."""
    if settings.redis_url:
        from .worker import process_task_job  # noqa: PLC0415 — Celery is optional

        process_task_job.delay(task_id, options)
        return
    global _pool
    if _pool is None:
        _pool = ThreadPoolExecutor(max_workers=settings.workers, thread_name_prefix="warqly-worker")
    _pool.submit(process_task, task_id, options)
