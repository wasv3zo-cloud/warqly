"""
OCR PDF: turns a scanned PDF into a searchable one.

Each scanned page is rendered at 300 DPI and passed to Tesseract, which returns
the same picture with an invisible, selectable text layer on top. Pages that
already contain real text are copied unchanged, so mixed documents keep their
original quality.

`repair` is for text that looks right but copies as rubbish, common in Arabic
files: the letters of those pages become drawings that look the same, and the
text Tesseract reads from them goes on top. The page does not offer it yet: it
has only been tried on files made for the test, not on real broken ones.
"""
from __future__ import annotations

import contextlib
from pathlib import Path
from typing import Literal

import pikepdf
import pymupdf
from pydantic import BaseModel

from .base import ServerTool, ToolUserError, run_ghostscript
from .compress import ghostscript
from .pages import set_bookmarks
from .ocr_engine import check_languages, page_to_pdf, tesseract

MAX_PAGES = 50  # free-tier limit; OCR costs ~1–3 s of CPU per page
DPI = 300


class OcrOptions(BaseModel):
    lang: Literal["ara", "eng", "ara+eng"] = "ara+eng"
    repair: bool = False


def has_text(page: pymupdf.Page) -> bool:
    return len(page.get_text("text").strip()) > 20


def _repaired(src: Path, workdir: Path, lang: str, pages: list[int]) -> Path:
    """`src` with the text of `pages` replaced: drawn letters, and the words read from them."""
    gs = ghostscript()
    if not gs:
        raise ToolUserError("toolUnavailable")
    drawn, dest = workdir / "drawn.pdf", workdir / "repaired.pdf"
    run_ghostscript([gs, "-sDEVICE=pdfwrite", "-dNoOutputFonts", "-dNOPAUSE", "-dBATCH", "-dQUIET", "-dSAFER"], src, drawn)
    with contextlib.ExitStack() as stack:
        doc = stack.enter_context(pymupdf.open(drawn))
        for index in pages:
            page = doc[index]
            page.remove_rotation()
            image = workdir / f"text-{index}.png"
            page.get_pixmap(dpi=DPI).save(image)
            words = stack.enter_context(pymupdf.open(page_to_pdf(image, lang, text_only=True)))
            page.show_pdf_page(page.rect, words, 0)
        doc.save(dest, garbage=3, deflate=True)
    return dest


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

        written = [i for i, page in enumerate(doc) if has_text(page)]
        kept = _repaired(src, workdir, lang, written) if opts.repair and written else src
        original = stack.enter_context(pikepdf.open(kept))
        out = stack.enter_context(pikepdf.new())
        for index, page in enumerate(doc):
            if index in written:
                out.pages.append(original.pages[index])
                continue
            image = workdir / f"page-{index}.jpg"
            page.get_pixmap(dpi=DPI).save(image, jpg_quality=85)
            single = stack.enter_context(pikepdf.open(page_to_pdf(image, lang)))
            out.pages.append(single.pages[0])
        toc = doc.get_toc()
        out.save(dest)
    if toc:
        with pymupdf.open(dest) as made:
            set_bookmarks(made, toc)
            made.saveIncr()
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
