"""
PDF → Word (.docx) with proper Arabic support.

For every page:
  * pages with real text are rebuilt from glyph positions (see `arabic_text`),
    keeping headings, bold, bullet points, tables and images;
  * scanned pages (no text layer) are OCR'd with Tesseract when it is installed,
    otherwise the page picture is inserted so nothing is lost.

Arabic paragraphs are written as true right-to-left Word paragraphs (bidi,
right-aligned, RTL runs with complex-script font and size), so the document
opens correctly in Word and can be edited straight away.
"""
from __future__ import annotations

import io
import re
import statistics
from pathlib import Path
from typing import Literal

import pymupdf
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt
from pydantic import BaseModel

from .arabic_text import Line, is_arabic, line_from_raw
from .base import ServerTool, ToolUserError
from .ocr_engine import check_languages, installed_languages, page_to_text, tesseract

pymupdf.no_recommend_layout()  # silence an advert printed on every table search

MAX_PAGES = 100
FONT = "Arial"  # has Arabic glyphs on every Windows/Office install
BULLET = re.compile(r"^\s*[•●▪◦‣\-–]\s*")


class PdfToWordOptions(BaseModel):
    ocr: Literal["auto", "off"] = "auto"
    lang: Literal["ara", "eng", "ara+eng"] = "ara+eng"


# ------------------------------------------------------------ docx helpers --

def _set_rtl(paragraph, rtl: bool) -> None:
    ppr = paragraph._p.get_or_add_pPr()
    if rtl:
        ppr.append(OxmlElement("w:bidi"))
        paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT


def _add_run(paragraph, text: str, *, rtl: bool, bold: bool = False, size: float | None = None) -> None:
    run = paragraph.add_run(text)
    run.bold = bold
    rpr = run._r.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.insert(0, fonts)
    for attr in ("w:ascii", "w:hAnsi", "w:cs"):
        fonts.set(qn(attr), FONT)
    if size:
        run.font.size = Pt(size)
        szcs = OxmlElement("w:szCs")
        szcs.set(qn("w:val"), str(int(size * 2)))
        rpr.append(szcs)  # Word sizes Arabic text by szCs, not sz
    if bold:
        rpr.append(OxmlElement("w:bCs"))
    if rtl:
        rpr.append(OxmlElement("w:rtl"))


def _paragraph(doc, text: str, *, rtl: bool, bold=False, size=None, style=None):
    p = doc.add_paragraph(style=style)
    _set_rtl(p, rtl)
    _add_run(p, text, rtl=rtl, bold=bold, size=size)
    return p


def _text_rtl(text: str) -> bool:
    arabic = sum(is_arabic(c) for c in text)
    latin = sum(c.isascii() and c.isalpha() for c in text)
    return arabic > latin


# ------------------------------------------------------------- page logic --

def is_scanned(page: pymupdf.Page) -> bool:
    """A page is a scan when it has (almost) no text, or when one picture covers it.

    The second case catches PDFs that already went through OCR: their text is an
    invisible layer laid over the page photo. Reading that layer would give the
    photo plus a copy of the text in a tiny font, so these pages are re-read with
    OCR and written as normal editable text instead.
    """
    if len(page.get_text("text").strip()) <= 20:
        return True
    area = page.rect.width * page.rect.height
    for info in page.get_image_info():
        rect = pymupdf.Rect(info["bbox"]) & page.rect
        if rect.width * rect.height >= 0.8 * area:
            return True
    return False


def _lines_in(page: pymupdf.Page, clip=None) -> list[Line]:
    raw = page.get_text("rawdict", clip=clip, flags=pymupdf.TEXTFLAGS_RAWDICT & ~pymupdf.TEXT_PRESERVE_IMAGES)
    lines = []
    for block in raw["blocks"]:
        for raw_line in block.get("lines", []):
            line = line_from_raw(raw_line)
            if line:
                lines.append(line)
    return lines


def _group_paragraphs(lines: list[Line]) -> list[list[Line]]:
    """Joins consecutive lines into paragraphs; breaks on bullets, size changes and large gaps."""
    paragraphs: list[list[Line]] = []
    for line in lines:
        if paragraphs:
            prev = paragraphs[-1][-1]
            gap = line.bbox[1] - prev.bbox[3]
            same_style = abs(line.size - prev.size) < 0.6 and line.bold == prev.bold
            if same_style and 0 <= gap < prev.size * 0.9 and not BULLET.match(line.text):
                paragraphs[-1].append(line)
                continue
        paragraphs.append([line])
    return paragraphs


def _inside(rect, bbox) -> bool:
    x0, y0, x1, y1 = bbox
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return rect.x0 <= cx <= rect.x1 and rect.y0 <= cy <= rect.y1


def _write_text_page(doc, page: pymupdf.Page, body_size: float) -> None:
    tables = []
    try:
        tables = list(page.find_tables().tables)
    except Exception:  # table detection is best-effort
        tables = []

    # Collect page elements with their vertical position, then emit top to bottom.
    elements: list[tuple[float, str, object]] = []
    table_rects = [pymupdf.Rect(t.bbox) for t in tables]
    for t, rect in zip(tables, table_rects):
        elements.append((rect.y0, "table", t))

    lines = [ln for ln in _lines_in(page) if not any(_inside(r, ln.bbox) for r in table_rects)]
    for para in _group_paragraphs(lines):
        elements.append((para[0].bbox[1], "para", para))

    for info in page.get_image_info(xrefs=True):
        if info.get("xref"):
            rect = pymupdf.Rect(info["bbox"])
            if rect.width > 30 and rect.height > 30:  # skip decorations
                elements.append((rect.y0, "image", (info["xref"], rect)))

    elements.sort(key=lambda e: e[0])
    for _, kind, item in elements:
        if kind == "para":
            _write_paragraph(doc, item, body_size)
        elif kind == "table":
            _write_table(doc, page, item)
        else:
            _write_image(doc, page, *item)


def _write_paragraph(doc, para: list[Line], body_size: float) -> None:
    text = " ".join(line.text for line in para)
    rtl = _text_rtl(text)
    size = para[0].size
    bold = all(line.bold for line in para)
    if size >= body_size * 1.6 and len(text) < 150:
        style, size = "Heading 1", None
    elif size >= body_size * 1.25 and len(text) < 200:
        style, size = "Heading 2", None
    elif BULLET.match(text):
        style, text = "List Bullet", BULLET.sub("", text)
    else:
        style = None
    _paragraph(doc, text, rtl=rtl, bold=bold, size=size, style=style)


def _write_table(doc, page: pymupdf.Page, table) -> None:
    rows = table.rows
    ncols = max(len(r.cells) for r in rows)
    first_row_text = " ".join(" ".join(ln.text for ln in _lines_in(page, c)) for c in rows[0].cells if c)
    rtl = _text_rtl(first_row_text)

    word_table = doc.add_table(rows=len(rows), cols=ncols)
    word_table.style = "Table Grid"
    if rtl:  # first column on the right, as in the PDF
        word_table._tbl.tblPr.append(OxmlElement("w:bidiVisual"))
    for r, row in enumerate(rows):
        # PDF cells are left→right; an RTL Word table's first column is the rightmost one.
        cells = list(reversed(row.cells)) if rtl else list(row.cells)
        for c, cell_rect in enumerate(cells):
            if not cell_rect:
                continue
            text = " ".join(ln.text for ln in _lines_in(page, pymupdf.Rect(cell_rect)))
            target = word_table.cell(r, c).paragraphs[0]
            cell_rtl = _text_rtl(text) or rtl
            _set_rtl(target, cell_rtl)
            _add_run(target, text, rtl=cell_rtl, bold=(r == 0))
    doc.add_paragraph()


def _write_image(doc, page: pymupdf.Page, xref: int, rect: pymupdf.Rect) -> None:
    try:
        pix = pymupdf.Pixmap(page.parent, xref)
        if pix.n - pix.alpha >= 4:  # CMYK → RGB, Word can't show CMYK PNGs
            pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
        data = pix.tobytes("png")
    except Exception:
        return
    width_cm = min(rect.width / 72 * 2.54, 16)
    doc.add_picture(io.BytesIO(data), width=Cm(width_cm))
    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER


def _write_scanned_page(doc, page: pymupdf.Page, workdir: Path, lang: str | None) -> None:
    image = workdir / f"scan-{page.number}.png"
    page.get_pixmap(dpi=300 if lang else 150).save(image)
    if not lang:  # no OCR available: keep the picture so nothing is lost
        doc.add_picture(str(image), width=Cm(16))
        return
    # Tesseract wraps mixed-direction runs in invisible LRM/RLM marks; Word doesn't need them.
    text = page_to_text(image, lang).replace("\u200e", "").replace("\u200f", "")
    for block in re.split(r"\n\s*\n", text):
        joined = " ".join(part.strip() for part in block.splitlines() if part.strip())
        if joined:
            _paragraph(doc, joined, rtl=_text_rtl(joined))


# ------------------------------------------------------------------- tool --

def run(inputs: list[Path], workdir: Path, opts: PdfToWordOptions) -> list[Path]:
    src = inputs[0]
    try:
        pdf = pymupdf.open(src)
    except Exception as exc:
        raise ToolUserError("wrongType") from exc

    with pdf:
        if pdf.needs_pass:
            raise ToolUserError("encrypted")
        if pdf.page_count > MAX_PAGES:
            raise ToolUserError("tooManyPages")

        scanned = [is_scanned(p) for p in pdf]
        lang = None
        if opts.ocr == "auto" and any(scanned) and tesseract():
            lang = check_languages(opts.lang) if installed_languages() else None

        # The most common text size on text pages is "body"; bigger means heading.
        sizes = [ln.size for p, s in zip(pdf, scanned) if not s for ln in _lines_in(p)]
        body_size = statistics.mode(sizes) if sizes else 11.0

        doc = Document()
        normal = doc.styles["Normal"]
        normal.font.name = FONT
        normal.font.size = Pt(12)
        normal.element.rPr.rFonts.set(qn("w:cs"), FONT)
        for section in doc.sections:
            section.left_margin = section.right_margin = Cm(2)
            section.top_margin = section.bottom_margin = Cm(2)

        for index, page in enumerate(pdf):
            if index:
                doc.add_page_break()
            if scanned[index]:
                _write_scanned_page(doc, page, workdir, lang)
            else:
                _write_text_page(doc, page, body_size)

    dest = workdir / f"{src.stem}.docx"
    doc.save(dest)
    return [dest]


tool = ServerTool(
    slug="pdf-to-word",
    extensions=(".pdf",),
    max_files=1,
    max_mb=50,
    options=PdfToWordOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: True,  # works without Tesseract; scanned pages then become pictures
)
