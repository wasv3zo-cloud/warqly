"""Database engine, session factory and table models (SQLAlchemy 2.0 style)."""
from __future__ import annotations

import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import JSON, BigInteger, DateTime, Enum, ForeignKey, String, Text, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

from .config import settings

_url = settings.db_url.replace("postgresql://", "postgresql+psycopg://", 1)
engine = create_engine(
    _url,
    # SQLite needs this to be shared between the API and worker threads.
    connect_args={"check_same_thread": False} if _url.startswith("sqlite") else {},
    pool_pre_ping=True,
)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def utcnow() -> datetime:
    """Naive UTC: compares correctly in both SQLite and PostgreSQL."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class TaskStatus(str, enum.Enum):
    created = "created"        # waiting for uploads
    queued = "queued"          # waiting for a worker
    processing = "processing"
    done = "done"
    failed = "failed"


class Task(Base):
    """One processing job: a tool, its input files, options and result."""

    __tablename__ = "tasks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    tool: Mapped[str] = mapped_column(String(40), index=True)
    status: Mapped[TaskStatus] = mapped_column(Enum(TaskStatus), default=TaskStatus.created)
    options: Mapped[dict] = mapped_column(JSON, default=dict)  # always empty since 1.6.4; kept so older databases still open
    error: Mapped[str | None] = mapped_column(String(40))  # a code the UI translates
    output_name: Mapped[str | None] = mapped_column(Text)
    output_size: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime())
    expires_at: Mapped[datetime] = mapped_column(DateTime(), index=True)

    files: Mapped[list[TaskFile]] = relationship(
        back_populates="task", cascade="all, delete-orphan", order_by="TaskFile.position"
    )

    @property
    def input_size(self) -> int:
        return sum(f.size_bytes for f in self.files)


class TaskFile(Base):
    """An uploaded input file. Only metadata lives here; bytes are in storage."""

    __tablename__ = "task_files"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    position: Mapped[int]
    storage_key: Mapped[str] = mapped_column(Text)
    original_name: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column(BigInteger)

    task: Mapped[Task] = relationship(back_populates="files")


def init_db() -> None:
    Base.metadata.create_all(engine)
