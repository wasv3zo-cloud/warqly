"""Deletes tasks (rows and files) whose retention period is over."""
from __future__ import annotations

import logging

from sqlalchemy import select

from .db import SessionLocal, Task, utcnow
from .storage import get_storage

log = logging.getLogger("warqly.cleanup")


def delete_task(db, task: Task) -> None:
    get_storage().delete_prefix(task.id)
    db.delete(task)


def delete_expired() -> int:
    with SessionLocal() as db:
        expired = db.scalars(select(Task).where(Task.expires_at < utcnow())).all()
        for task in expired:
            delete_task(db, task)
        db.commit()
    if expired:
        log.info("deleted %d expired task(s)", len(expired))
    return len(expired)
