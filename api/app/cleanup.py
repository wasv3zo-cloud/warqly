"""Deletes tasks (rows and files) whose retention period is over, and files no task owns any more."""
from __future__ import annotations

import logging
import shutil
import tempfile
from datetime import timedelta
from pathlib import Path

from sqlalchemy import select

from .config import settings
from .db import SessionLocal, Task, TaskStatus, utcnow
from .storage import get_storage

log = logging.getLogger("warqly.cleanup")


def delete_task(db, task: Task) -> None:
    get_storage().delete_prefix(task.id)
    db.delete(task)


def _sweep(db) -> None:
    """On Windows a file still open somewhere can't be deleted; its folder is tried again here until it goes."""
    stored = settings.data_dir / "files"
    folders = [*(stored.iterdir() if stored.exists() else []), *Path(tempfile.gettempdir()).glob("warqly-job-*")]
    owned = {task_id[:8] for task_id in db.scalars(select(Task.id))}  # read after the folders: a row comes before its files
    for folder in folders:
        if folder.name.removeprefix("warqly-job-")[:8] not in owned:
            shutil.rmtree(folder, ignore_errors=True)


def delete_expired() -> int:
    with SessionLocal() as db:
        # One still at work is left alone, a day at most: its time starts again when it is done.
        waiting = Task.status.in_((TaskStatus.queued, TaskStatus.processing))
        expired = db.scalars(select(Task).where(Task.expires_at < utcnow(), ~waiting | (Task.expires_at < utcnow() - timedelta(days=1)))).all()
        for task in expired:
            delete_task(db, task)
        db.commit()
        _sweep(db)
    if expired:
        log.info("deleted %d expired task(s)", len(expired))
    return len(expired)
