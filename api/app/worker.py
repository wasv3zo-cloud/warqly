"""
Celery worker entry point (Docker / production only).

Run with:  celery -A app.worker worker --loglevel=info
Also schedules the cleanup job every 5 minutes (run beat with `-B`).
"""
from celery import Celery

from .config import settings
from .db import init_db
from .processing import process_task

celery_app = Celery("warqly", broker=settings.redis_url, backend=None)
celery_app.conf.update(task_acks_late=True, worker_prefetch_multiplier=1)
celery_app.conf.beat_schedule = {"cleanup": {"task": "app.worker.cleanup_job", "schedule": 300.0}}

init_db()


@celery_app.task(name="app.worker.process_task_job")
def process_task_job(task_id: str, options: dict) -> None:
    process_task(task_id, options)


@celery_app.task(name="app.worker.cleanup_job")
def cleanup_job() -> int:
    from .cleanup import delete_expired

    return delete_expired()
