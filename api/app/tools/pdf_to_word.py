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
from docx.shared import Cm, Pt, RGBColor
from pydantic import BaseModel

from .arabic_text import Line, is_arabic, line_from_raw
from .base import ServerTool, ToolUserError
from .ocr_engine import check_languages, installed_languages, page_to_text, tesseract

pymupdf.no_recommend_layout()  # silence an advert printed on every table search

MAX_PAGES = 100
FONT = "Arial"  # has Arabic glyphs on every Windows/Office install
BULLET = re.compile(r"^\s*[•●▪◦‣\-–]\s*")
NUMBERED = re.compile(r"^\s*\d{1,3}\s*[.)-]\s*\S")  # "1. …", "2) …": a list item starts a new paragraph


class PdfToWordOptions(BaseModel):
    ocr: Literal["auto", "off"] = "auto"
    lang: Literal["ara", "eng", "ara+eng"] = "ara+eng"


# ------------------------------------------------------------ docx helpers --

def _set_rtl(paragraph, rtl: bool) -> None:
    # A right-to-left paragraph starts at the right by itself; an explicit jc="right" means
    # "end" to LibreOffice and some Word versions, which pushed short Arabic lines to the left.
    if rtl:
        paragraph._p.get_or_add_pPr().append(OxmlElement("w:bidi"))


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


def _paragraph(doc, text: str, *, rtl: bool, bold=False, size=None, style=None, center=False):
    p = doc.add_paragraph(style=style)
    _set_rtl(p, rtl)
    if center:
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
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


def _join_fragments(lines: list[Line]) -> list[Line]:
    """
    Word often writes one visual line as several pieces (a list number, its dot, the text, a
    closing bracket, a split name). Pieces on the same baseline and close together become one
    line again, ordered right→left for Arabic, so "1" "." "الإنشاء…" stays "1. الإنشاء…".
    """
    def near(g, ln):
        gx0, gy0 = min(f.bbox[0] for f in g), min(f.bbox[1] for f in g)
        gx1, gy1 = max(f.bbox[2] for f in g), max(f.bbox[3] for f in g)
        overlap = min(gy1, ln.bbox[3]) - max(gy0, ln.bbox[1])
        gap = max(ln.bbox[0] - gx1, gx0 - ln.bbox[2])
        return overlap > 0.6 * min(gy1 - gy0, ln.bbox[3] - ln.bbox[1]) and gap < 2 * ln.size

    groups: list[list[Line]] = []
    for ln in sorted(lines, key=lambda l: ((l.bbox[1] + l.bbox[3]) / 2, l.bbox[0])):
        # A piece may bridge two groups (the middle of three pieces): merge them all.
        hits = [g for g in groups[-4:] if near(g, ln)]
        for g in hits[1:]:
            hits[0].extend(g)
            groups.remove(g)
        if hits:
            hits[0].append(ln)
        else:
            groups.append([ln])
    groups.sort(key=lambda g: min(f.bbox[1] for f in g))
    out = []
    for g in groups:
        rtl = any(f.rtl for f in g)
        g.sort(key=lambda f: -f.bbox[2] if rtl else f.bbox[0])
        text = g[0].text
        for prev, f in zip(g, g[1:]):
            a, b = prev.ink or prev.bbox, f.ink or f.bbox
            gap = (a[0] - b[2]) if rtl else (b[0] - a[2])
            space = gap > 0.18 * f.size or (text[-1:] in ".:" and f.text[:1].isalpha())
            text += (" " if space else "") + f.text
        main = max(g, key=lambda f: f.bbox[2] - f.bbox[0])
        bbox = (min(f.bbox[0] for f in g), min(f.bbox[1] for f in g), max(f.bbox[2] for f in g), max(f.bbox[3] for f in g))
        out.append(Line(text=text, rtl=rtl, bbox=bbox, size=max(f.size for f in g), bold=main.bold))
    return out


def _grid(table) -> tuple[list[float], list[float]]:
    """
    The table's real column and row edges. Word draws each cell border as a thin filled box,
    which the table finder reads as extra hair-thin columns and rows (a 2-column table came out
    with 6); edges closer than a few points are one edge.
    """
    def edges(values, lo, hi):
        clusters: list[list[float]] = []
        for v in sorted(values):
            if clusters and v - clusters[-1][0] <= 14:
                clusters[-1].append(v)
            else:
                clusters.append([v])
        # Inner edges sit mid-border; the outer ones are the table's own box.
        mids = [(c[0] + c[-1]) / 2 for c in clusters]
        return [lo] + mids[1:-1] + [hi] if len(mids) > 1 else [lo, hi]
    cells = [c for row in table.rows for c in row.cells if c]
    x0, y0, x1, y1 = table.bbox
    xs = edges([c[0] for c in cells] + [c[2] for c in cells], x0, x1)
    ys = edges([c[1] for c in cells] + [c[3] for c in cells], y0, y1)
    return xs, ys


def _group_paragraphs(lines: list[Line]) -> list[list[Line]]:
    """Joins consecutive lines into paragraphs; breaks on bullets, size changes and large gaps."""
    paragraphs: list[list[Line]] = []
    for line in lines:
        if paragraphs:
            prev = paragraphs[-1][-1]
            gap = line.bbox[1] - prev.bbox[3]
            same_style = abs(line.size - prev.size) < 0.6 and line.bold == prev.bold
            if same_style and 0 <= gap < prev.size * 0.9 and not BULLET.match(line.text) and not NUMBERED.match(line.text):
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

    lines = _join_fragments([ln for ln in _lines_in(page) if not any(_inside(r, ln.bbox) for r in table_rects)])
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
            _write_paragraph(doc, item, body_size, page.rect.width)
        elif kind == "table":
            _write_table(doc, page, item)
        else:
            _write_image(doc, page, *item)


def _centered(para: list[Line], page_width: float) -> bool:
    """Short lines sitting on the page's middle (cover pages, titles) were centred."""
    mid = page_width / 2
    return all(abs((ln.bbox[0] + ln.bbox[2]) / 2 - mid) < page_width * 0.03 and ln.bbox[2] - ln.bbox[0] < page_width * 0.6
               for ln in para)


def _write_paragraph(doc, para: list[Line], body_size: float, page_width: float) -> None:
    text = " ".join(line.text for line in para)
    rtl = _text_rtl(text)
    size = para[0].size
    bold = all(line.bold for line in para)
    if size >= body_size * 1.6 and len(text) < 150:
        style = "Heading 1"
    elif size >= body_size * 1.25 and len(text) < 200:
        style = "Heading 2"
    elif BULLET.match(text):
        style, text = "List Bullet", BULLET.sub("", text)
    else:
        style = None
    _paragraph(doc, text, rtl=rtl, bold=bold, size=size, style=style, center=_centered(para, page_width))


def _write_table(doc, page: pymupdf.Page, table) -> None:
    xs, ys = _grid(table)
    # Text of each grid cell, top row first, left column first; rows with no text at all
    # (left over from the border boxes) are dropped.
    grid = []
    for y0, y1 in zip(ys, ys[1:]):
        row = []
        for x0, x1 in zip(xs, xs[1:]):
            lines = _join_fragments(_lines_in(page, pymupdf.Rect(x0, y0, x1, y1)))
            row.append((" ".join(ln.text for ln in lines), all(ln.bold for ln in lines) if lines else False))
        if any(text for text, _ in row):
            grid.append(row)
    if not grid:
        return
    rtl = _text_rtl(" ".join(text for row in grid for text, _ in row))

    word_table = doc.add_table(rows=len(grid), cols=len(grid[0]))
    word_table.style = "Table Grid"
    word_table.autofit = False
    if rtl:  # first column on the right, as in the PDF
        word_table._tbl.tblPr.append(OxmlElement("w:bidiVisual"))
    # Column widths as in the PDF (a narrow "page" column beside a wide "topic" one).
    widths = [Pt(b - a) for a, b in zip(xs, xs[1:])]
    for c, width in enumerate(reversed(widths) if rtl else widths):
        word_table._tbl.tblGrid.gridCol_lst[c].w = width  # LibreOffice reads the grid
        for cell in word_table.columns[c].cells:
            cell.width = width  # Word reads the cells
    for r, row in enumerate(grid):
        # PDF cells are left→right; an RTL Word table's first column is the rightmost one.
        for c, (text, bold) in enumerate(reversed(row) if rtl else row):
            target = word_table.cell(r, c).paragraphs[0]
            cell_rtl = _text_rtl(text) or rtl
            _set_rtl(target, cell_rtl)
            _add_run(target, text, rtl=cell_rtl, bold=bold or r == 0)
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
        normal.paragraph_format.space_after = Pt(4)
        normal.paragraph_format.line_spacing = 1.0
        # Headings keep the PDF's size and black ink, not the Word theme's blue.
        for name in ("Heading 1", "Heading 2"):
            heading = doc.styles[name]
            heading.font.name = FONT
            heading.font.color.rgb = RGBColor(0, 0, 0)
            heading.element.rPr.rFonts.set(qn("w:cs"), FONT)
            heading.paragraph_format.space_before = Pt(8)
            heading.paragraph_format.space_after = Pt(4)
        # Page size and side margins from the PDF, so lines wrap where they did there.
        text_pages = [p for p, s in zip(pdf, scanned) if not s]
        boxes = [ln.bbox for p in text_pages for ln in _lines_in(p)]
        first = text_pages[0].rect if text_pages else pdf[0].rect
        side = lambda v: max(Cm(1), min(Pt(v), Cm(3)))
        for section in doc.sections:
            section.page_width, section.page_height = Pt(first.width), Pt(first.height)
            section.left_margin = side(min(b[0] for b in boxes)) if boxes else Cm(2)
            section.right_margin = side(first.width - max(b[2] for b in boxes)) if boxes else Cm(2)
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
