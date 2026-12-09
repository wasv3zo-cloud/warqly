"""
File storage behind a tiny interface, so the same code runs on local disk
(development, Windows) or on MinIO/S3 (Docker, production).

Keys look like "<task_id>/in-0.pdf" or "<task_id>/out.pdf"; deleting a task
removes everything under its prefix.
"""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import BinaryIO, Protocol

from .config import settings


class Storage(Protocol):
    def save(self, key: str, stream: BinaryIO) -> None: ...
    def download_to(self, key: str, dest: Path) -> None: ...
    def upload_from(self, key: str, src: Path) -> None: ...
    def open(self, key: str) -> BinaryIO: ...
    def delete_prefix(self, prefix: str) -> None: ...


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if self.root.resolve() not in path.parents:  # never escape the storage root
            raise ValueError("invalid key")
        return path

    def save(self, key: str, stream: BinaryIO) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as out:
            shutil.copyfileobj(stream, out, length=1024 * 1024)

    def download_to(self, key: str, dest: Path) -> None:
        shutil.copyfile(self._path(key), dest)

    def upload_from(self, key: str, src: Path) -> None:
        with src.open("rb") as f:
            self.save(key, f)

    def open(self, key: str) -> BinaryIO:
        return self._path(key).open("rb")

    def delete_prefix(self, prefix: str) -> None:
        shutil.rmtree(self._path(prefix), ignore_errors=True)


class S3Storage:
    def __init__(self):
        import boto3  # imported lazily: not needed in lite mode

        self.bucket = settings.s3_bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint or None,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
        )
        try:
            self.client.head_bucket(Bucket=self.bucket)
        except Exception:
            self.client.create_bucket(Bucket=self.bucket)

    def save(self, key: str, stream: BinaryIO) -> None:
        self.client.upload_fileobj(stream, self.bucket, key)

    def download_to(self, key: str, dest: Path) -> None:
        self.client.download_file(self.bucket, key, str(dest))

    def upload_from(self, key: str, src: Path) -> None:
        self.client.upload_file(str(src), self.bucket, key)

    def open(self, key: str) -> BinaryIO:
        return self.client.get_object(Bucket=self.bucket, Key=key)["Body"]

    def delete_prefix(self, prefix: str) -> None:
        listing = self.client.list_objects_v2(Bucket=self.bucket, Prefix=prefix.rstrip("/") + "/")
        keys = [{"Key": o["Key"]} for o in listing.get("Contents", [])]
        if keys:
            self.client.delete_objects(Bucket=self.bucket, Delete={"Objects": keys})


_storage: Storage | None = None


def get_storage() -> Storage:
    global _storage
    if _storage is None:
        _storage = S3Storage() if settings.storage == "s3" else LocalStorage(settings.data_dir / "files")
    return _storage
