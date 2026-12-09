"""Protect (encrypt) and unlock (decrypt) PDFs with pikepdf / qpdf — no external program needed."""
from __future__ import annotations

from pathlib import Path

import pikepdf
from pydantic import BaseModel, Field

from .base import ServerTool, ToolUserError


class ProtectOptions(BaseModel):
    password: str = Field(min_length=4, max_length=128)


class UnlockOptions(BaseModel):
    password: str = Field(default="", max_length=128)


def protect(inputs: list[Path], workdir: Path, opts: ProtectOptions) -> list[Path]:
    src = inputs[0]
    dest = workdir / f"{src.stem}_protected.pdf"
    try:
        with pikepdf.open(src) as pdf:
            # AES-256; the same password opens the file and grants full rights.
            pdf.save(dest, encryption=pikepdf.Encryption(user=opts.password, owner=opts.password, R=6))
    except pikepdf.PasswordError as exc:
        raise ToolUserError("encrypted") from exc
    except pikepdf.PdfError as exc:
        raise ToolUserError("wrongType") from exc
    return [dest]


def unlock(inputs: list[Path], workdir: Path, opts: UnlockOptions) -> list[Path]:
    src = inputs[0]
    dest = workdir / f"{src.stem}_unlocked.pdf"
    try:
        with pikepdf.open(src, password=opts.password) as pdf:
            pdf.save(dest)  # saving without `encryption` writes an unencrypted copy
    except pikepdf.PasswordError as exc:
        raise ToolUserError("wrongPassword") from exc
    except pikepdf.PdfError as exc:
        raise ToolUserError("wrongType") from exc
    return [dest]


protect_tool = ServerTool(
    slug="protect-pdf", extensions=(".pdf",), max_files=1, max_mb=100,
    options=ProtectOptions, run=protect, is_available=lambda: True,  # type: ignore[arg-type]
)
unlock_tool = ServerTool(
    slug="unlock-pdf", extensions=(".pdf",), max_files=1, max_mb=100,
    options=UnlockOptions, run=unlock, is_available=lambda: True,  # type: ignore[arg-type]
)
