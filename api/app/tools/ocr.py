"""
OCR PDF: turns a scanned PDF into a searchable one.

Each scanned page is rendered at 300 DPI and passed to Tesseract, which returns
the same picture with an invisible, selectable text layer on top. Pages that
already contain real text are copied unchanged, so mixed documents keep their
original quality.
"""
from __future__ import annotations

import contextlib
from pathlib import Path
from typing import Literal

import pikepdf
import pymupdf
from pydantic import BaseModel

from .base import ServerTool, ToolUserError
from .ocr_engine import check_languages, page_to_pdf, tesseract

MAX_PAGES = 50  # free-tier limit; OCR costs ~1–3 s of CPU per page
DPI = 300


class OcrOptions(BaseModel):
    lang: Literal["ara", "eng", "ara+eng"] = "ara+eng"


def has_text(page: pymupdf.Page) -> bool:
    return len(page.get_text("text").strip()) > 20


def run(inputs: list[Path], workdir: Path, opts: OcrOptions) -> list[Path]:
    lang = check_languages(opts.lang)
    src = inputs[0]
    dest = workdir / f"{src.stem}_ocr.pdf"

    # ExitStack closes every file before returning: Windows cannot delete open temp files,
    # and pikepdf needs the per-page PDFs to stay open until the final save.
    with contextlib.ExitStack() as stack:
        try:
            doc = stack.enter_context(pymupdf.open(src))
        except Exception as exc:
            raise ToolUserError("wrongType") from exc
        if doc.needs_pass:
            raise ToolUserError("encrypted")
        if doc.page_count > MAX_PAGES:
            raise ToolUserError("tooManyPages")

        original = stack.enter_context(pikepdf.open(src))
        out = stack.enter_context(pikepdf.new())
        for index, page in enumerate(doc):
            if has_text(page):
                out.pages.append(original.pages[index])
                continue
            image = workdir / f"page-{index}.jpg"
            page.get_pixmap(dpi=DPI).save(image, jpg_quality=85)
            single = stack.enter_context(pikepdf.open(page_to_pdf(image, workdir / f"page-{index}", lang)))
            out.pages.append(single.pages[0])
        out.save(dest)
    return [dest]


tool = ServerTool(
    slug="ocr-pdf",
    extensions=(".pdf",),
    max_files=1,
    max_mb=50,
    options=OcrOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: tesseract() is not None,
)
