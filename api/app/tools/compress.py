"""Compress PDF with Ghostscript's pdfwrite device, by preset or down to a target size."""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ..config import settings
from .base import ServerTool, find_program, run_ghostscript

# Ghostscript presets, from smallest output to best quality.
PRESETS = {"extreme": "/screen", "recommended": "/ebook", "low": "/printer"}

# For a maximum size: picture resolution (dpi) and JPEG coarseness (Ghostscript's QFactor), best first.
# Small steps, so that a 10 MB limit gives a file near 10 MB and not one of 1 MB.
TARGET_STEPS: tuple[tuple[int, float], ...] = (
    (300, 0.15), (300, 0.2), (300, 0.28), (300, 0.4), (250, 0.4), (220, 0.4), (200, 0.4), (170, 0.4), (150, 0.4),
    (150, 0.76), (110, 0.76), (72, 0.76), (72, 1.3), (50, 1.3), (36, 1.3),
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


def _gs(gs: str, src: Path, dest: Path, *settings: str) -> None:
    run_ghostscript([
        gs, "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.5", "-dDetectDuplicateImages=true", "-dCompressFonts=true",
        "-dNOPAUSE", "-dBATCH", "-dQUIET", "-dSAFER", *settings,
    ], src, dest)


def _step(gs: str, src: Path, dest: Path, dpi: int, coarse: float) -> None:
    half = "[2 1 1 2]" if coarse > 0.5 else "[1 1 1 1]"  # colour at half resolution, for the smaller files only
    jpeg = f"<< /QFactor {coarse} /Blend 1 /HSamples {half} /VSamples {half} >>"
    _gs(
        gs, src, dest,
        "-dPassThroughJPEGImages=false",  # or a photo that needs no scaling would keep its size
        "-dDownsampleColorImages=true", "-dDownsampleGrayImages=true", "-dDownsampleMonoImages=true",
        "-dColorImageDownsampleType=/Bicubic", "-dGrayImageDownsampleType=/Bicubic",
        f"-dColorImageResolution={dpi}", f"-dGrayImageResolution={dpi}",
        f"-dMonoImageResolution={max(dpi * 2, 150)}",  # text scans stay readable
        "-dColorImageDownsampleThreshold=1.0", "-dGrayImageDownsampleThreshold=1.0",
        # Left to itself Ghostscript keeps some small pictures lossless, and those can be the larger ones.
        *(["-dAutoFilterColorImages=false", "-dAutoFilterGrayImages=false",
           "-dColorImageFilter=/DCTEncode", "-dGrayImageFilter=/DCTEncode"] if dpi <= 72 else []),
        "-c", f"<< /ColorACSImageDict {jpeg} /GrayACSImageDict {jpeg} /ColorImageDict {jpeg} /GrayImageDict {jpeg} >>"
              " setdistillerparams", "-f",
    )


def _to_target(gs: str, src: Path, dest: Path, limit: int, scratch: Path) -> None:
    """Writes to `dest` the best-quality version of `src` that is at most `limit` bytes,
    or the smallest one Ghostscript can make when none fits."""
    if src.stat().st_size <= limit:
        shutil.copyfile(src, dest)
        return
    best, best_size = src, src.stat().st_size
    low, high = 0, len(TARGET_STEPS)
    while low < high:  # each step is smaller than the one before, so halve the range: four runs at most
        middle = (low + high) // 2
        trial = scratch / f"step{middle}.pdf"
        _step(gs, src, trial, *TARGET_STEPS[middle])
        size = trial.stat().st_size
        if size <= limit:
            high = middle
        else:
            low = middle + 1
        # The largest that fits; until one does, the smallest.
        if best_size < size <= limit or (best_size > limit and size < best_size):
            best, best_size = trial, size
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
            _gs(gs, src, dest, f"-dPDFSETTINGS={PRESETS[opts.level]}")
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
