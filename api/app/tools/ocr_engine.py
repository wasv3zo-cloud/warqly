"""Thin wrapper around the Tesseract command-line program (Arabic + English OCR)."""
from __future__ import annotations

import functools
import subprocess
from pathlib import Path

from ..config import settings
from .base import ToolUserError, find_program, run_command

# Codes the user can pick in the UI → Tesseract language strings.
LANGS = {"ara": "ara", "eng": "eng", "ara+eng": "ara+eng"}


def tesseract() -> str | None:
    return find_program(
        settings.tesseract_path, "tesseract",
        windows_dirs=("Program Files/Tesseract-OCR/tesseract.exe",),
    )


@functools.lru_cache(maxsize=1)
def installed_languages() -> frozenset[str]:
    exe = tesseract()
    if not exe:
        return frozenset()
    try:
        out = subprocess.run([exe, "--list-langs"], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=20).stdout
    except (OSError, subprocess.SubprocessError):
        return frozenset()
    return frozenset(line.strip() for line in out.splitlines()[1:] if line.strip())


def check_languages(lang: str) -> str:
    wanted = LANGS[lang]
    missing = [code for code in wanted.split("+") if code not in installed_languages()]
    if missing:
        raise ToolUserError("ocrLanguageMissing")
    return wanted


def page_to_pdf(image: Path, out_base: Path, lang: str) -> Path:
    """OCRs one page image into a single-page PDF: the original image plus an invisible text layer."""
    run_command([tesseract(), str(image), str(out_base), "-l", lang, "--psm", "3", "pdf"], timeout=180)
    return out_base.with_suffix(".pdf")


def page_to_text(image: Path, lang: str) -> str:
    """OCRs one page image to plain text (Tesseract already returns Arabic in logical order)."""
    try:
        result = subprocess.run(
            [tesseract(), str(image), "stdout", "-l", lang, "--psm", "3"],
            capture_output=True, stdin=subprocess.DEVNULL, timeout=180, check=True,
        )
    except subprocess.TimeoutExpired as exc:
        raise ToolUserError("timeout") from exc
    return result.stdout.decode("utf-8", errors="replace")
