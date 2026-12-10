"""Merge PDF on the engine side, for files dropped on the desktop quick menu."""
from __future__ import annotations

from pathlib import Path

import pikepdf
from pydantic import BaseModel

from .base import ServerTool, ToolUserError


class MergeOptions(BaseModel):
    pass


def merge(inputs: list[Path], workdir: Path, _opts: MergeOptions) -> list[Path]:
    out = pikepdf.new()
    for src in inputs:  # in the order given (the quick menu sorts by file name)
        try:
            with pikepdf.open(src) as pdf:
                out.pages.extend(pdf.pages)
        except pikepdf.PasswordError as exc:
            raise ToolUserError("encrypted") from exc
        except pikepdf.PdfError as exc:
            raise ToolUserError("wrongType") from exc
    dest = workdir / "merged.pdf"
    out.save(dest)
    return [dest]


tool = ServerTool(slug="merge-pdf", extensions=(".pdf",), max_files=50, max_mb=200,
                  options=MergeOptions, run=merge, is_available=lambda: True)  # type: ignore[arg-type]
