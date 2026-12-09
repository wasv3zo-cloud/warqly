"""Compress PDF with Ghostscript's pdfwrite device."""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from ..config import settings
from .base import ServerTool, find_program, run_command

# Ghostscript presets, from smallest output to best quality.
PRESETS = {"extreme": "/screen", "recommended": "/ebook", "low": "/printer"}


class CompressOptions(BaseModel):
    level: Literal["extreme", "recommended", "low"] = "recommended"


def ghostscript() -> str | None:
    return find_program(
        settings.gs_path, "gs", "gswin64c", "gswin32c",
        windows_dirs=("Program Files/gs/gs*/bin/gswin64c.exe",),
    )


def run(inputs: list[Path], workdir: Path, opts: CompressOptions) -> list[Path]:
    gs = ghostscript()
    assert gs, "checked by is_available"
    outputs = []
    for src in inputs:
        dest = workdir / f"{src.stem}_compressed.pdf"
        run_command([
            gs, "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.5",
            f"-dPDFSETTINGS={PRESETS[opts.level]}",
            "-dDetectDuplicateImages=true", "-dCompressFonts=true",
            "-dNOPAUSE", "-dBATCH", "-dQUIET", "-dSAFER",
            f"-sOutputFile={dest}", str(src),
        ])
        # Already-optimized files can grow; never hand back something bigger.
        if dest.stat().st_size >= src.stat().st_size:
            shutil.copyfile(src, dest)
        outputs.append(dest)
    return outputs


tool = ServerTool(
    slug="compress-pdf",
    extensions=(".pdf",),
    max_files=2,
    max_mb=200,
    options=CompressOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: ghostscript() is not None,
)
