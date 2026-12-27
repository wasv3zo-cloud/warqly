"""Compress PDF with Ghostscript's pdfwrite device, by preset or down to a target size."""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ..config import settings
from .base import ServerTool, find_program, gs_output, run_command

# Ghostscript presets, from smallest output to best quality.
PRESETS = {"extreme": "/screen", "recommended": "/ebook", "low": "/printer"}

# Tried in order when the user asks for a maximum size: best quality first, so the first
# step that fits is the sharpest file that meets the limit. The image resolution (dpi)
# overrides the preset's own for the last steps.
TARGET_STEPS: tuple[tuple[str, int | None], ...] = (
    ("/printer", None),
    ("/ebook", None),
    ("/ebook", 110),
    ("/screen", None),
    ("/screen", 50),
    ("/screen", 36),
)


class CompressOptions(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    level: Literal["extreme", "recommended", "low"] = "recommended"
    # Maximum size per file, e.g. the upload limit of the university's platform.
    target_mb: float | None = Field(default=None, alias="targetMb", gt=0, le=2000)


def ghostscript() -> str | None:
    return find_program(
        settings.gs_path, "gs", "gswin64c", "gswin32c",
        windows_dirs=("Program Files/gs/gs*/bin/gswin64c.exe",),
    )


def _gs(gs: str, src: Path, dest: Path, preset: str, dpi: int | None = None) -> None:
    args = [
        gs, "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.5",
        f"-dPDFSETTINGS={preset}",
        "-dDetectDuplicateImages=true", "-dCompressFonts=true",
    ]
    if dpi:
        args += [
            "-dDownsampleColorImages=true", "-dDownsampleGrayImages=true", "-dDownsampleMonoImages=true",
            f"-dColorImageResolution={dpi}", f"-dGrayImageResolution={dpi}",
            f"-dMonoImageResolution={max(dpi * 2, 150)}",  # text scans stay readable
            "-dColorImageDownsampleThreshold=1.0", "-dGrayImageDownsampleThreshold=1.0",
        ]
    args += ["-dNOPAUSE", "-dBATCH", "-dQUIET", "-dSAFER", gs_output(dest), str(src)]
    run_command(args)


def _to_target(gs: str, src: Path, dest: Path, limit: int, scratch: Path) -> None:
    """Writes to `dest` the best-quality version of `src` that is at most `limit` bytes,
    or the smallest one Ghostscript can make when none fits."""
    if src.stat().st_size <= limit:
        shutil.copyfile(src, dest)
        return
    best, best_size = src, src.stat().st_size
    for i, (preset, dpi) in enumerate(TARGET_STEPS):
        trial = scratch / f"step{i}.pdf"
        _gs(gs, src, trial, preset, dpi)
        size = trial.stat().st_size
        if size < best_size:
            best, best_size = trial, size
        if size <= limit:
            break
    shutil.copyfile(best, dest)


def run(inputs: list[Path], workdir: Path, opts: CompressOptions) -> list[Path]:
    gs = ghostscript()
    assert gs, "checked by is_available"
    outputs = []
    for n, src in enumerate(inputs):
        dest = workdir / f"{src.stem}_compressed.pdf"
        if opts.target_mb:
            scratch = workdir / f"target-{n}"
            scratch.mkdir()
            _to_target(gs, src, dest, int(opts.target_mb * 1024 * 1024), scratch)
            shutil.rmtree(scratch, ignore_errors=True)
        else:
            _gs(gs, src, dest, PRESETS[opts.level])
            # Already-optimized files can grow; never hand back something bigger.
            if dest.stat().st_size >= src.stat().st_size:
                shutil.copyfile(src, dest)
        outputs.append(dest)
    return outputs


tool = ServerTool(
    slug="compress-pdf",
    extensions=(".pdf",),
    max_files=50,
    max_mb=200,
    options=CompressOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: ghostscript() is not None,
)
