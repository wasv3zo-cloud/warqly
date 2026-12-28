"""Thin wrapper around the Tesseract command-line program (Arabic + English OCR)."""
from __future__ import annotations

import functools
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from ..config import settings
from .base import ToolUserError, find_program, run_command, run_program

# Codes the user can pick in the UI → Tesseract language strings.
LANGS = {"ara": "ara", "eng": "eng", "ara+eng": "ara+eng"}
# Tesseract takes the dots of Arabic letters for noise and drops whole lines, without a word:
# https://github.com/tesseract-ocr/tesseract/issues/4582
READ = ["--psm", "3", "-c", "textord_noise_rejrows=0"]


def tesseract() -> str | None:
    return find_program(
        settings.tesseract_path, "tesseract",
        windows_dirs=("Program Files/Tesseract-OCR/tesseract.exe",),
    )


def _place(folder: Path) -> dict:
    """Where to run Tesseract so that it never sees a non-English path.

    On Windows it can't open one unless the whole system is set to that language, and both the program and the
    user's files sit under the user's name: C:\\Users\\تركي. So it runs in `folder` with file names only, and finds
    its language data by a relative path."""
    data = os.environ.get("TESSDATA_PREFIX")
    if not data:
        return {"cwd": folder}
    try:
        near = os.path.relpath(data, folder)
    except ValueError:  # another drive
        near = data
    if not near.isascii():  # installed in a folder with an Arabic name: use a copy, which goes with the temporary files
        copy = Path(tempfile.gettempdir()) / "tessdata"
        if not copy.exists():
            half = Path(tempfile.mkdtemp(dir=copy.parent))
            shutil.copytree(data, half / "tessdata", copy_function=shutil.copyfile)
            try:
                (half / "tessdata").rename(copy)
            except OSError:  # the other worker made it first
                pass
            shutil.rmtree(half, ignore_errors=True)
        near = os.path.relpath(copy, folder)
    return {"cwd": folder, "env": {**os.environ, "TESSDATA_PREFIX": near}}


@functools.lru_cache(maxsize=1)
def installed_languages() -> frozenset[str]:
    exe = tesseract()
    if not exe:
        return frozenset()
    try:
        out = subprocess.run([exe, "--list-langs"], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=20,
                             **_place(Path(tempfile.gettempdir()))).stdout
    except (OSError, subprocess.SubprocessError):
        return frozenset()
    return frozenset(line.strip() for line in out.splitlines()[1:] if line.strip())


def check_languages(lang: str) -> str:
    wanted = LANGS[lang]
    missing = [code for code in wanted.split("+") if code not in installed_languages()]
    if missing:
        raise ToolUserError("ocrLanguageMissing")
    return wanted


def page_to_pdf(image: Path, lang: str, text_only: bool = False) -> Path:
    """OCRs one page image into a single-page PDF: the original image plus an invisible text layer, or that layer alone."""
    run_command([tesseract(), image.name, image.stem, "-l", lang, *READ,
                 *(["-c", "textonly_pdf=1"] if text_only else []), "pdf"], timeout=180, **_place(image.parent))
    return image.with_suffix(".pdf")


def page_to_text(image: Path, lang: str) -> str:
    """OCRs one page image to plain text (Tesseract already returns Arabic in logical order)."""
    try:
        out = run_program([tesseract(), image.name, "stdout", "-l", lang, *READ], timeout=180, **_place(image.parent))
    except subprocess.TimeoutExpired as exc:
        raise ToolUserError("timeout") from exc
    return out.decode("utf-8", errors="replace")
