"""
PDF → Word (.docx) with proper Arabic support.

For every page:
  * pages with real text are rebuilt from glyph positions (see `arabic_text`),
    keeping fonts, bold, italics, colours, lists, tables with their shading, pictures
    (also side by side with text), spacing and page numbers;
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
from docx.enum.table import WD_ALIGN_VERTICAL, WD_ROW_HEIGHT_RULE, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor
from pydantic import BaseModel

from .arabic_text import Line, Style, is_arabic, line_from_raw
from .base import ServerTool, ToolUserError
from .ocr_engine import check_languages, installed_languages, page_to_text, tesseract

pymupdf.no_recommend_layout()  # silence an advert printed on every table search

MAX_PAGES = 100
FONT = "Arial"  # has Arabic glyphs on every Windows/Office install
BULLET = re.compile(r"^\s*[•●▪◦‣\-–]\s*")
# Fonts most Windows/Office installs have; anything else falls back to FONT.
FONTS = ("Arial", "Times New Roman", "Calibri", "Cambria", "Tahoma", "Segoe UI", "Verdana", "Georgia", "Courier New",
         "Simplified Arabic", "Traditional Arabic", "Sakkal Majalla", "Arabic Typesetting", "Aldhabi", "Andalus")
LATIN = re.compile(r"([(\[]?[A-Za-z][A-Za-z0-9 .,&'’\-–/:]*[A-Za-z0-9.][)\]]?|[(\[]?[A-Za-z][)\]]?)")
DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
Runs = list[tuple[str, Style]]
NUMBERED = re.compile(r"^\s*\d{1,3}\s*[.)-]\s*\S")  # "1. …", "2) …": a list item starts a new paragraph


class PdfToWordOptions(BaseModel):
    ocr: Literal["auto", "off"] = "auto"
    lang: Literal["ara", "eng", "ara+eng"] = "ara+eng"


# ------------------------------------------------------------ docx helpers --

def _font(pdf_name: str) -> str:
    """The Word font for a PDF font name ("TimesNewRomanPS-BoldMT" → "Times New Roman")."""
    key = re.sub(r"[^a-z]", "", pdf_name.lower())
    return next((name for name in FONTS if key.startswith(re.sub(r"[^a-z]", "", name.lower()))), FONT)


def _set_rtl(paragraph, rtl: bool) -> None:
    # A right-to-left paragraph starts at the right by itself; an explicit jc="right" means
    # "end" to LibreOffice and some Word versions, which pushed short Arabic lines to the left.
    if rtl:
        paragraph._p.get_or_add_pPr().insert_element_before(
            OxmlElement("w:bidi"), "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing",
            "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment", "w:outlineLvl", "w:rPr", "w:sectPr")


def _add_run(paragraph, text: str, style: Style, *, rtl: bool) -> None:
    run = paragraph.add_run(text)
    rpr = run._r.get_or_add_rPr()

    def add(tag: str, **attrs: str) -> None:  # children must follow the schema's order
        el = OxmlElement(tag)
        for name, value in attrs.items():
            el.set(qn(f"w:{name}"), value)
        rpr.append(el)

    font = _font(style.font)
    add("w:rFonts", ascii=font, hAnsi=font, cs=font)
    # Arabic has its own bold, italic and size switches (…Cs). Bold is stated either way,
    # so a plain word inside a heading stays plain.
    for tag, on in (("b", style.bold), ("i", style.italic)):
        add(f"w:{tag}", val="1" if on else "0")
        add(f"w:{tag}Cs", val="1" if on else "0")
    if max((style.color >> 16) & 255, (style.color >> 8) & 255, style.color & 255) > 40:  # not (almost) black
        add("w:color", val=f"{style.color:06X}")
    for tag in ("w:sz", "w:szCs"):
        add(tag, val=str(int(style.size * 2)))
    if rtl:
        add("w:rtl")


def _add_runs(paragraph, runs: Runs, *, rtl: bool) -> None:
    for text, style in runs:
        if not rtl:
            _add_run(paragraph, text, style, rtl=False)
            continue
        # Latin inside an Arabic paragraph is its own left-to-right run, brackets included.
        for i, part in enumerate(LATIN.split(text)):
            if part:
                _add_run(paragraph, part, style, rtl=i % 2 == 0)


def _text_rtl(text: str) -> bool:
    arabic = sum(is_arabic(c) for c in text)
    latin = sum(c.isascii() and c.isalpha() for c in text)
    return arabic > 0 and arabic * 3 >= latin


def _shade(cell, color: str) -> None:
    shd = OxmlElement("w:shd")
    for name, value in (("val", "clear"), ("color", "auto"), ("fill", color)):
        shd.set(qn(f"w:{name}"), value)
    cell._tc.get_or_add_tcPr().append(shd)


def _table_borders(table, color: str | None) -> None:
    """Grid lines in the PDF's colour; none when the PDF drew none."""
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        line = OxmlElement(f"w:{side}")
        for name, value in (("val", "single" if color else "nil"), ("sz", "4"), ("space", "0"), ("color", color or "auto")):
            line.set(qn(f"w:{name}"), value)
        borders.append(line)
    table._tbl.tblPr.insert_element_before(borders, "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook")


def _bottom_border(paragraph, color: str, distance: float) -> None:
    borders, line = OxmlElement("w:pBdr"), OxmlElement("w:bottom")
    for name, value in (("val", "single"), ("sz", "6"), ("space", str(max(1, min(31, round(distance))))), ("color", color)):
        line.set(qn(f"w:{name}"), value)
    borders.append(line)
    paragraph._p.get_or_add_pPr().insert_element_before(
        borders, "w:shd", "w:tabs", "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:topLinePunct",
        "w:autoSpaceDE", "w:autoSpaceDN", "w:bidi", "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing",
        "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment", "w:outlineLvl", "w:rPr", "w:sectPr")


def _page_number_footer(section, style: Style) -> None:
    p = section.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _add_run(p, "", style, rtl=False)
    run = p.runs[0]._r
    for kind, text in (("begin", None), (None, "PAGE"), ("end", None)):
        el = OxmlElement("w:fldChar" if kind else "w:instrText")
        if kind:
            el.set(qn("w:fldCharType"), kind)
        else:
            el.text = text
        run.append(el)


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


def _join_runs(pieces: list[tuple[bool, Runs]]) -> Runs:
    """Concatenates runs, each piece with or without a space before it; equal neighbours merge."""
    out: Runs = []
    for space, runs in pieces:
        for i, (text, style) in enumerate(runs):
            if space and i == 0 and out:
                out[-1] = (out[-1][0] + " ", out[-1][1])
            if out and out[-1][1] == style:
                out[-1] = (out[-1][0] + text, style)
            else:
                out.append((text, style))
    return out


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

        def logical(f: Line) -> Runs:
            # A piece of punctuation alone (":)") was read left→right; in an Arabic line it goes "):".
            if rtl and not f.rtl and not any(c.isalnum() for c in f.text):
                return [(t[::-1], style) for t, style in reversed(f.styled())]
            return f.styled()

        pieces = [(False, logical(g[0]))]
        for prev, f in zip(g, g[1:]):
            a, b = prev.ink or prev.bbox, f.ink or f.bbox
            gap = (a[0] - b[2]) if rtl else (b[0] - a[2])
            pieces.append((gap > 0.18 * f.size or (prev.text[-1:] in ".:" and f.text[:1].isalpha()), logical(f)))
        runs = _join_runs(pieces)
        main = max(g, key=lambda f: f.bbox[2] - f.bbox[0])
        bbox = (min(f.bbox[0] for f in g), min(f.bbox[1] for f in g), max(f.bbox[2] for f in g), max(f.bbox[3] for f in g))
        out.append(Line(text="".join(t for t, _ in runs), rtl=rtl, bbox=bbox, size=max(f.size for f in g), bold=main.bold, runs=runs))
    return out


def _grid(table, x_centers: list[float], y_centers: list[float]) -> tuple[list[float], list[float]]:
    """
    The table's real column and row edges. Word draws each cell border as a thin filled box,
    which the table finder reads as extra hair-thin columns and rows (a 2-column table came out
    with 6). A thin strip with no text centred in it is a border, not a column.
    """
    def edges(values, lo, hi, centers):
        clusters: list[list[float]] = []
        for v in sorted(set(values)):
            if clusters and v - clusters[-1][-1] <= 14 and not any(clusters[-1][-1] < c < v for c in centers):
                clusters[-1].append(v)
            else:
                clusters.append([v])
        # Inner edges sit mid-border; the outer ones are the table's own box.
        mids = [(c[0] + c[-1]) / 2 for c in clusters]
        return [lo] + mids[1:-1] + [hi] if len(mids) > 1 else [lo, hi]
    cells = [c for row in table.rows for c in row.cells if c]
    x0, y0, x1, y1 = table.bbox
    xs = edges([c[0] for c in cells] + [c[2] for c in cells], x0, x1, x_centers)
    ys = edges([c[1] for c in cells] + [c[3] for c in cells], y0, y1, y_centers)
    return xs, ys


def _group_paragraphs(lines: list[Line], width: float | None = None) -> list[list[Line]]:
    """
    Joins consecutive lines into paragraphs. A line starts a new one when it is a list item,
    looks different, sits further down, or when its first word would have fitted on the line
    before (so that line ended on purpose). `width` is the room a line had.
    """
    width = width or max((ln.bbox[2] - ln.bbox[0] for ln in lines), default=0)
    paragraphs: list[list[Line]] = []
    for line in lines:
        if paragraphs:
            prev = paragraphs[-1][-1]
            gap = line.bbox[1] - prev.bbox[3]
            line_width = line.bbox[2] - line.bbox[0]
            word = line_width * len(line.text.split()[0]) / len(line.text)
            room = width - (prev.bbox[2] - prev.bbox[0])
            continues = (
                abs(line.size - prev.size) < 1.1
                and prev.styled()[-1][1].bold == line.styled()[0][1].bold  # the style carries over the line end
                and -0.5 * prev.size < gap < prev.size * 0.9
                and min(line.bbox[2], prev.bbox[2]) > max(line.bbox[0], prev.bbox[0])  # same column
                and room < word + 1.5 * line.size
                and not BULLET.match(line.text) and not NUMBERED.match(line.text)
            )
            if continues:
                paragraphs[-1].append(line)
                continue
        paragraphs.append([line])
    return paragraphs


def _box(items) -> pymupdf.Rect:
    """The rectangle around lines, or around the lines of one paragraph."""
    boxes = [i.bbox for i in items]
    return pymupdf.Rect(min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def _inside(rect, bbox) -> bool:
    x0, y0, x1, y1 = bbox
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return rect.x0 <= cx <= rect.x1 and rect.y0 <= cy <= rect.y1


def _hex(color) -> str:
    return "".join(f"{round(max(0, min(1, c)) * 255):02X}" for c in color)


def _page_number_line(page: pymupdf.Page) -> Line | None:
    """The page's own number printed at its foot, when it is there."""
    foot = [ln for ln in _lines_in(page) if ln.bbox[1] > page.rect.height * 0.88]
    return next((ln for ln in foot if ln.text.translate(DIGITS) == str(page.number + 1)), None)


class _PageWriter:
    """Writes one page's text, tables and pictures, spaced as in the PDF."""

    def __init__(self, doc, page: pymupdf.Page, body_size: float, *, skip: Line | None):
        self.doc, self.page, self.body_size = doc, page, body_size
        section = doc.sections[0]
        self.left, self.right = section.left_margin.pt, page.rect.width - section.right_margin.pt
        self.cursor = section.top_margin.pt  # how far down the page the text has come
        self.new_page = page.number > 0
        self.fills, self.rules, self.hairlines = [], [], []
        for d in page.get_drawings():
            rect, color = d["rect"], d.get("fill") or d.get("color")
            if color is None or len(color) != 3:
                continue
            if min(rect.width, rect.height) <= 2.5:
                self.hairlines.append((rect, _hex(color)))
            if rect.height <= 2.5 and rect.width > page.rect.width * 0.5:
                self.rules.append((rect.y0, _hex(color)))
            elif d.get("fill") and rect.height > 5 and rect.width > 5 and (d.get("fill_opacity") or 1) > 0.5:
                self.fills.append((rect, _hex(color)))

        try:
            tables = list(page.find_tables().tables)
        except Exception:  # table detection is best-effort
            tables = []
        rects = [pymupdf.Rect(t.bbox) for t in tables]
        self.rules = [r for r in self.rules if not any(t.y0 - 3 <= r[0] <= t.y1 + 3 for t in rects)]
        lines = _join_fragments([ln for ln in _lines_in(page) if not any(_inside(r, ln.bbox) for r in rects)
                                 and not (skip and ln.bbox == skip.bbox)])
        # (box, kind, item), later written top to bottom
        paragraphs = _group_paragraphs(lines)
        self.elements = [(r, "table", t) for t, r in zip(tables, rects)]
        self.elements += [(_box(p), "para", p) for p in paragraphs]
        # A rule close under a paragraph becomes its border; others stand on their own.
        for y, color in self.rules:
            if not any(self._underlines(y, p[-1].bbox[3]) for p in paragraphs):
                self.elements.append((pymupdf.Rect(self.left, y - 1, self.right, y), "rule", color))
        for info in page.get_image_info(xrefs=True):
            rect = pymupdf.Rect(info["bbox"])
            if info.get("xref") and rect.width > 30 and rect.height > 30:  # skip decorations
                self.elements.append((rect, "image", info["xref"]))
        self.elements.sort(key=lambda e: e[0].y0)

    def write(self) -> None:
        done: set[int] = set()
        for i, (box, kind, item) in enumerate(self.elements):
            if i in done:
                continue
            band = self._beside(i, done)
            if band:
                done |= band
                self._write_side_by_side([self.elements[j] for j in sorted(band)])
            elif kind == "table":
                self._write_table(item, box)
            elif kind == "rule":
                p = self._line(box.y0)
                _bottom_border(p, item, 1)
                self.cursor = box.y1
            else:
                p = self._paragraph(self.doc, box.y0)
                self._fill(p, kind, item, box, self.left, self.right)
                self.cursor = max(self.cursor, self._bottom(p, kind, item, box))

    # -- spacing ----------------------------------------------------------

    def _paragraph(self, container, y: float, first=None):
        """A new paragraph starting `y` points down the page."""
        p = first or container.add_paragraph()
        p.paragraph_format.space_before = Pt(max(0.0, min((y - self.cursor) * 0.94, 300)))
        if self.new_page:
            p.paragraph_format.page_break_before = True
            self.new_page = False
        return p

    def _line(self, y: float):
        """An empty paragraph one point high."""
        p = self._paragraph(self.doc, y)
        p.paragraph_format.line_spacing = Pt(1)
        _add_run(p, "", Style(size=1), rtl=False)
        return p

    @staticmethod
    def _underlines(rule: float, bottom: float) -> bool:
        return bottom - 2 <= rule <= bottom + 16

    def _bottom(self, p, kind: str, item, box) -> float:
        """Where the paragraph ends, taking its line spacing and a rule under it into account."""
        bottom = box.y1
        if kind != "para":
            return bottom
        if len(item) > 1:
            pitch = (item[-1].bbox[1] - item[0].bbox[1]) / (len(item) - 1)
            p.paragraph_format.line_spacing = Pt(pitch)
            p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.AT_LEAST
            bottom = box.y0 + pitch * len(item)
        for y, color in self.rules:
            if self._underlines(y, box.y1):
                _bottom_border(p, color, y - box.y1)
                return max(bottom, y)
        return bottom

    # -- content ----------------------------------------------------------

    def _fill(self, p, kind: str, item, box, left: float, right: float) -> None:
        """Puts a paragraph's text or a picture into `p`, aligned as it sat between `left` and `right`."""
        middle = (box.x0 + box.x1) / 2
        centered = abs(middle - (left + right) / 2) < max(4, (right - left) * 0.03) and box.width < (right - left) * 0.85
        if kind == "image":
            self._picture(p, item, box, right - left)
            p.alignment = (WD_ALIGN_PARAGRAPH.CENTER if centered
                           else WD_ALIGN_PARAGRAPH.LEFT if middle < (left + right) / 2 else WD_ALIGN_PARAGRAPH.RIGHT)
            return

        runs = _join_runs([(True, ln.styled()) for ln in item])
        text = "".join(t for t, _ in runs)
        rtl = _text_rtl(text)
        size = item[0].size
        if size >= self.body_size * 1.6 and len(text) < 150:
            p.style = "Heading 1"
        elif size >= self.body_size * 1.25 and len(text) < 200:
            p.style = "Heading 2"
        elif BULLET.match(text):
            p.style = "List Bullet"
            cut = BULLET.match(text).end()
            while cut:  # the list style draws the bullet; drop the typed one
                head, style = runs[0]
                runs[:1] = [(head[cut:], style)] if len(head) > cut else []
                cut = max(0, cut - len(head))
        _set_rtl(p, rtl)
        if centered:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        elif len(item) == 1 and (box.x0 - left < 12 and right - box.x1 > 40 if rtl else right - box.x1 < 12 and box.x0 - left > 12):
            # Text against the far side, e.g. numbers in an Arabic table. "end" is clear in both directions.
            jc = OxmlElement("w:jc")
            jc.set(qn("w:val"), "end")
            p._p.get_or_add_pPr().insert_element_before(jc, "w:textDirection", "w:textAlignment", "w:outlineLvl", "w:rPr", "w:sectPr")
        elif not rtl and len(item) > 1:  # hanging or first-line indent (reference lists)
            rest = min(ln.bbox[0] for ln in item[1:])
            if rest - left > 6:
                p.paragraph_format.left_indent = Pt(rest - left)
            if abs(item[0].bbox[0] - rest) > 6:
                p.paragraph_format.first_line_indent = Pt(item[0].bbox[0] - rest)
        _add_runs(p, runs, rtl=rtl)

    def _picture(self, p, xref: int, box, room: float) -> None:
        pdf = self.page.parent
        try:
            pix = pymupdf.Pixmap(pdf, xref)
            if pix.n - pix.alpha != 3 or pix.colorspace is None:  # CMYK and friends → RGB
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            mask = pdf.extract_image(xref).get("smask")
            if mask:  # transparency is stored apart; without it a logo gets a black box
                pix = pymupdf.Pixmap(pymupdf.Pixmap(pix, 0) if pix.alpha else pix, pymupdf.Pixmap(pdf, mask))
            data = pix.tobytes("png")
        except Exception:  # an unreadable picture shouldn't stop the document
            return
        scale = min(1.0, room / box.width)
        p.add_run().add_picture(io.BytesIO(data), width=Pt(box.width * scale), height=Pt(box.height * scale))

    # -- pictures beside text ---------------------------------------------

    def _beside(self, i: int, done: set[int]) -> set[int]:
        """Elements standing next to each other around a picture (a cover's two logos and the text between)."""
        rest = [j for j in range(len(self.elements)) if j not in done and self.elements[j][1] in ("para", "image")]
        if i not in rest:
            return set()
        band = {i}
        grew = True
        while grew:
            grew = False
            box = _box_union(self.elements[j][0] for j in band)
            for j in rest:
                b = self.elements[j][0]
                if j not in band and min(b.y1, box.y1) - max(b.y0, box.y0) > 0.5 * min(b.height, box.height):
                    band.add(j)
                    grew = True
        has_picture = any(self.elements[j][1] == "image" for j in band)
        return band if has_picture and len(self._columns([self.elements[j] for j in band])) > 1 else set()

    @staticmethod
    def _columns(elements) -> list[list]:
        columns: list[list] = []
        for e in sorted(elements, key=lambda e: e[0].x0):
            if columns and e[0].x0 < max(o[0].x1 for o in columns[-1]) - 2:
                columns[-1].append(e)
            else:
                columns.append([e])
        return columns

    def _write_side_by_side(self, elements) -> None:
        columns = self._columns(elements)
        boxes = [_box_union(e[0] for e in col) for col in columns]
        edges = [self.left] + [(a.x1 + b.x0) / 2 for a, b in zip(boxes, boxes[1:])] + [self.right]
        for i in range(1, len(columns) - 1):  # keep a middle column symmetric, so centred text stays centred
            middle = (boxes[i].x0 + boxes[i].x1) / 2
            half = min(middle - edges[i], edges[i + 1] - middle)
            edges[i], edges[i + 1] = middle - half, middle + half
        whole = _box_union(boxes)
        table = self._new_table(1, len(columns), whole.y0, [b - a for a, b in zip(edges, edges[1:])])
        for cell, col, x0, x1 in zip(table.rows[0].cells, columns, edges, edges[1:]):
            first = cell.paragraphs[0]
            self.cursor = whole.y0
            for box, kind, item in sorted(col, key=lambda e: e[0].y0):
                p = self._paragraph(cell, box.y0, first)
                first = None
                self._fill(p, kind, item, box, x0, x1)
                self.cursor = self._bottom(p, kind, item, box)
        self.cursor = whole.y1

    # -- tables -----------------------------------------------------------

    def _new_table(self, rows: int, cols: int, y: float, widths: list[float]):
        # A table can't have space above it, so an empty line of exactly that height goes first.
        gap = self._paragraph(self.doc, self.cursor)
        gap.paragraph_format.line_spacing = Pt(max(1.0, min((y - self.cursor) * 0.94, 300)))
        _add_run(gap, "", Style(size=1), rtl=False)
        table = self.doc.add_table(rows=rows, cols=cols)
        table.autofit = False
        for c, width in enumerate(widths):
            table._tbl.tblGrid.gridCol_lst[c].w = Pt(width)  # LibreOffice reads the grid
            for cell in table.columns[c].cells:
                cell.width = Pt(width)  # Word reads the cells
        return table

    def _write_table(self, found, box) -> None:
        inside = _lines_in(self.page, box)
        words = self.page.get_text("words", clip=box)
        xs, ys = _grid(found, [(w[0] + w[2]) / 2 for w in words], [(w[1] + w[3]) / 2 for w in words])
        columns = list(zip(xs, xs[1:]))
        rows = []
        for y0, y1 in zip(ys, ys[1:]):
            cells = [_join_fragments(_lines_in(self.page, pymupdf.Rect(x0, y0, x1, y1))) for x0, x1 in columns]
            if any(cells):  # rows with no text are left over from the border boxes
                rows.append((y0, y1, cells))
        if not rows:
            return
        rtl = _text_rtl(" ".join(ln.text for ln in inside))
        order = list(range(len(columns)))[::-1] if rtl else list(range(len(columns)))

        table = self._new_table(len(rows), len(columns), box.y0, [columns[c][1] - columns[c][0] for c in order])
        table.style = "Table Grid"
        if rtl:  # first column on the right, as in the PDF
            table._tbl.tblPr.insert_element_before(
                OxmlElement("w:bidiVisual"), "w:tblStyleRowBandSize", "w:tblStyleColBandSize", "w:tblW", "w:jc",
                "w:tblCellSpacing", "w:tblInd", "w:tblBorders", "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook")
        colors = [color for rect, color in self.hairlines if _inside(box + (-3, -3, 3, 3), rect)]
        _table_borders(table, statistics.mode(colors) if colors else None)
        if abs((box.x0 + box.x1) / 2 - (self.left + self.right) / 2) < 12:
            table.alignment = WD_TABLE_ALIGNMENT.CENTER
        else:  # indent from the side the table starts at
            indent = OxmlElement("w:tblInd")
            indent.set(qn("w:w"), str(round(max(0, self.right - box.x1 if rtl else box.x0 - self.left) * 20)))
            indent.set(qn("w:type"), "dxa")
            table._tbl.tblPr.insert_element_before(indent, "w:tblBorders", "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook")
        for row, (y0, y1, cells) in zip(table.rows, rows):
            row.height, row.height_rule = Pt((y1 - y0) * 0.97), WD_ROW_HEIGHT_RULE.AT_LEAST
            for target, c in zip(row.cells, order):
                x0, x1 = columns[c]
                area = pymupdf.Rect(x0, y0, x1, y1)
                target.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                shade = [color for rect, color in self.fills if (rect & area).get_area() > 0.6 * area.get_area()]
                if shade and shade[-1] != "FFFFFF":  # painted last = on top
                    _shade(target, shade[-1])
                first = target.paragraphs[0]
                for para in _group_paragraphs(cells[c], x1 - x0 - 11):
                    p = first or target.add_paragraph()
                    first = None
                    self._fill(p, "para", para, _box(para), x0, x1)
        self.cursor = box.y1


def _box_union(boxes) -> pymupdf.Rect:
    whole = pymupdf.Rect()
    for b in boxes:
        whole |= b
    return whole


def _write_scanned_page(doc, page: pymupdf.Page, workdir: Path, lang: str | None) -> None:
    image = workdir / f"scan-{page.number}.png"
    page.get_pixmap(dpi=300 if lang else 150).save(image)
    text = ""
    if lang:
        # Tesseract wraps mixed-direction runs in invisible LRM/RLM marks; Word doesn't need them.
        text = page_to_text(image, lang).replace("\u200e", "").replace("\u200f", "")
    blocks = [" ".join(part.strip() for part in block.splitlines() if part.strip()) for block in re.split(r"\n\s*\n", text)]
    first = True
    for joined in filter(None, blocks):
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(6)
        p.paragraph_format.page_break_before = first and page.number > 0
        first = False
        rtl = _text_rtl(joined)
        _set_rtl(p, rtl)
        _add_runs(p, [(joined, Style(size=12))], rtl=rtl)
    if first:  # no OCR, or it read nothing: keep the picture so nothing is lost
        section = doc.sections[0]
        p = doc.add_paragraph()
        p.paragraph_format.page_break_before = page.number > 0
        room = section.page_width - section.left_margin - section.right_margin
        height = section.page_height - section.top_margin - section.bottom_margin - Pt(12)
        scale = min(room / page.rect.width, height / page.rect.height)
        p.add_run().add_picture(str(image), width=int(page.rect.width * scale), height=int(page.rect.height * scale))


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

        text_pages = [p for p, s in zip(pdf, scanned) if not s]
        # Printed page numbers become a real Word footer when most pages have one.
        numbers = {p.number: ln for p in text_pages if (ln := _page_number_line(p))}
        if len(numbers) < 2 or len(numbers) < len(text_pages) / 2:
            numbers = {}
        lines = [ln for p in text_pages for ln in _lines_in(p) if ln.text.translate(DIGITS) != str(p.number + 1) or p.number not in numbers]
        # The most common text size on text pages is "body"; bigger means heading.
        body_size = statistics.mode(ln.size for ln in lines) if lines else 11.0

        doc = Document()
        normal = doc.styles["Normal"]
        normal.font.name = FONT
        normal.font.size = Pt(12)
        normal.element.rPr.rFonts.set(qn("w:cs"), FONT)
        for name in ("Normal", "Heading 1", "Heading 2", "List Bullet"):  # all spacing comes from the PDF
            doc.styles[name].paragraph_format.space_before = Pt(0)
            doc.styles[name].paragraph_format.space_after = Pt(0)
            doc.styles[name].paragraph_format.line_spacing = 1.0
        for tight in doc.styles["List Bullet"].element.iter(qn("w:contextualSpacing")):
            tight.set(qn("w:val"), "0")
        for name in ("Heading 1", "Heading 2"):  # black, not the Word theme's blue
            doc.styles[name].font.color.rgb = RGBColor(0, 0, 0)
        # Page size and margins from the PDF, so lines and pages break where they did there.
        first = text_pages[0].rect if text_pages else pdf[0].rect
        clamp = lambda v, hi: Pt(max(28.0, min(v, hi)))  # 1 cm at least
        section = doc.sections[0]
        section.page_width, section.page_height = Pt(first.width), Pt(first.height)
        boxes = [ln.bbox for ln in lines] or [(57, 57, first.width - 57, first.height - 57)]
        section.left_margin = clamp(min(b[0] for b in boxes), 85)
        section.right_margin = clamp(first.width - max(b[2] for b in boxes), 85)
        section.top_margin = clamp(min(b[1] for b in boxes), 85)
        section.bottom_margin = clamp(first.height - max(b[3] for b in boxes) - 10, 57)
        section.header_distance = Pt(14)
        if numbers:
            line = next(iter(numbers.values()))
            section.footer_distance = Pt(max(14.0, first.height - line.bbox[3]))
            section.different_first_page_header_footer = 0 not in numbers
            _page_number_footer(section, line.styled()[0][1])

        for page, is_scan in zip(pdf, scanned):
            if is_scan:
                _write_scanned_page(doc, page, workdir, lang)
            else:
                _PageWriter(doc, page, body_size, skip=numbers.get(page.number)).write()
        if doc.element.body[-2].tag == qn("w:tbl"):  # Word wants a paragraph after the last table
            _add_run(doc.add_paragraph(), "", Style(size=1), rtl=False)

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
