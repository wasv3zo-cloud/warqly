"""
Application settings, read once from environment variables.

Every setting has a default that works on a single Windows or Linux machine
with no extra services ("lite mode"): SQLite, files on local disk, and an
in-process thread pool. Docker Compose overrides them to use PostgreSQL,
MinIO and Redis/Celery.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _list(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.getenv("DATA_DIR", BASE_DIR / "data")))
    database_url: str = os.getenv("DATABASE_URL", "")
    # Storage: "local" (default) or "s3" (MinIO / AWS S3).
    storage: str = os.getenv("STORAGE", "local")
    s3_endpoint: str = os.getenv("S3_ENDPOINT", "")
    s3_bucket: str = os.getenv("S3_BUCKET", "waraqa")
    s3_access_key: str = os.getenv("S3_ACCESS_KEY", "")
    s3_secret_key: str = os.getenv("S3_SECRET_KEY", "")
    # Queue: empty = in-process threads; set to a Redis URL to use Celery workers.
    redis_url: str = os.getenv("REDIS_URL", "")
    workers: int = int(os.getenv("WORKERS", "2"))
    # How long files live before automatic deletion.
    retention_minutes: int = int(os.getenv("RETENTION_MINUTES", "60"))
    cors_origins: list[str] = field(
        default_factory=lambda: _list(os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"))
    )
    # Desktop: a secret the app makes at every start. Requests must begin with "/<key>/", so other
    # programs and web pages on the computer can't drive the engine. Empty = no key (web server).
    access_key: str = os.getenv("ACCESS_KEY", "")
    # Desktop: one size limit for every tool instead of the website's per-tool ones. 0 = per tool.
    max_mb: int = int(os.getenv("MAX_MB", "0"))
    # Optional explicit paths when the programs are not on PATH (typical on Windows).
    gs_path: str = os.getenv("GS_PATH", "")
    soffice_path: str = os.getenv("SOFFICE_PATH", "")
    tesseract_path: str = os.getenv("TESSERACT_PATH", "")

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{(self.data_dir / 'waraqa.db').as_posix()}"


settings = Settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
