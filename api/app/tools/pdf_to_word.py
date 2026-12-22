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
from collections import Counter
from dataclasses import replace
from itertools import groupby
from pathlib import Path
from typing import Literal

import pymupdf
from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_ROW_HEIGHT_RULE, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor
from pydantic import BaseModel

from .arabic_text import Line, Style, is_arabic, lines_on
from .base import ServerTool, ToolUserError
from .ocr_engine import check_languages, installed_languages, page_to_text, tesseract

pymupdf.no_recommend_layout()  # silence an advert printed on every table search

MAX_PAGES = 100
FONT = "Arial"  # has Arabic glyphs on every Windows/Office install
BULLET = re.compile(r"^\s*(?:[•●▪◦‣]\s*|[-–]\s+)")  # a dash needs a space after it, or "-37%" is a list
# Fonts most Windows/Office installs have; anything else falls back to FONT.
FONTS = ("Arial", "Times New Roman", "Calibri", "Cambria", "Tahoma", "Segoe UI", "Verdana", "Georgia", "Courier New",
         "Simplified Arabic", "Traditional Arabic", "Sakkal Majalla", "Arabic Typesetting", "Aldhabi", "Andalus")
_WORDS = r"""[(\[]?[A-Za-z][A-Za-z0-9 .,&'’\-–/:]*[A-Za-z0-9.][)\]]?|[(\[]?[A-Za-z][)\]]?|["“][A-Za-z0-9][A-Za-z0-9 .,&'’\-–/:]*["”]"""
LATIN = re.compile(rf"((?:{_WORDS})(?: (?:{_WORDS}))*)")
DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
Runs = list[tuple[str, Style]]
LEADER = re.compile(r"\s*(?:\.{5,}|…{2,}|(?:\. ){5,})\s*")  # the dots of a table of contents
CAPTION = re.compile(r"^\s*(?:الشكل|شكل|الجدول|جدول|Figure|Fig\.?|Table)\s*[(\d]", re.I)
NUMBERED = re.compile(r"^\s*\d{1,3}\s*[.)-](?!\d)\s*\S")  # "1. …", "2) …": a list item starts a new paragraph


class PdfToWordOptions(BaseModel):
    ocr: Literal["auto", "off"] = "auto"
    lang: Literal["ara", "eng", "ara+eng"] = "ara+eng"


# ------------------------------------------------------------ docx helpers --

def _is_code(pdf_name: str) -> bool:
    return bool(re.search(r"mono|courier|consol|menlo", pdf_name, re.I))


def _code_line(line: Line) -> bool:
    return sum(len(t) for t, st in line.styled() if _is_code(st.font)) > len(line.text) / 2


def _font(pdf_name: str) -> str:
    """The Word font for a PDF font name ("TimesNewRomanPS-BoldMT" → "Times New Roman")."""
    key = re.sub(r"[^a-z]", "", pdf_name.lower())
    if _is_code(pdf_name):
        return "Courier New"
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


_AFTER_BORDER = (
    "w:shd", "w:tabs", "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap", "w:overflowPunct", "w:topLinePunct",
    "w:autoSpaceDE", "w:autoSpaceDN", "w:bidi", "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing",
    "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment", "w:outlineLvl", "w:rPr", "w:sectPr")


def _border(paragraph, color: str, distance: float, sides=("bottom",), kind: str = "single", width: float = 0.75) -> None:
    ppr = paragraph._p.get_or_add_pPr()
    borders = ppr.find(qn("w:pBdr"))
    if borders is None:
        borders = OxmlElement("w:pBdr")
        ppr.insert_element_before(borders, *_AFTER_BORDER)
    for side in sides:  # in the order the schema wants: top, left, bottom, right
        line = OxmlElement(f"w:{side}")
        for name, value in (("val", kind), ("sz", str(max(2, min(48, round(width * 8))))), ("space", str(max(1, min(31, round(distance))))), ("color", color)):
            line.set(qn(f"w:{name}"), value)
        borders.append(line)


def _shade_paragraph(paragraph, color: str) -> None:
    shd = OxmlElement("w:shd")
    for name, value in (("val", "clear"), ("color", "auto"), ("fill", color)):
        shd.set(qn(f"w:{name}"), value)
    paragraph._p.get_or_add_pPr().insert_element_before(shd, *_AFTER_BORDER[1:])


def _page_field(paragraph, style: Style) -> None:
    for kind, text in (("begin", None), (None, "PAGE"), ("end", None)):
        _add_run(paragraph, "", style, rtl=False)  # each part in its own run, or the number loses its look
        el = OxmlElement("w:fldChar" if kind else "w:instrText")
        if kind:
            el.set(qn("w:fldCharType"), kind)
        else:
            el.text = text
        paragraph.runs[-1]._r.append(el)


def _write_running(part, pieces: list[tuple[str, Line]], left: float, right: float) -> None:
    """A real Word header or footer; "#" in a piece stands for the page's number."""
    p = part.paragraphs[0]
    p.style = "Normal"
    rtl = any(_text_rtl(key) for key, _ in pieces)
    _set_rtl(p, rtl)
    middle = (left + right) / 2
    place = lambda ln: 1 if abs((ln.bbox[0] + ln.bbox[2]) / 2 - middle) < (right - left) * 0.1 else 0 if ((ln.bbox[0] + ln.bbox[2]) / 2 < middle) != rtl else 2
    p.paragraph_format.tab_stops.add_tab_stop(Pt((right - left) / 2), WD_TAB_ALIGNMENT.CENTER)
    p.paragraph_format.tab_stops.add_tab_stop(Pt(right - left), WD_TAB_ALIGNMENT.RIGHT)
    at = 0
    for key, line in sorted(pieces, key=lambda piece: place(piece[1])):
        style = line.styled()[0][1]
        if place(line) > at:
            _add_run(p, "\t" * (place(line) - at), style, rtl=rtl)
            at = place(line)
        elif p.runs:
            _add_run(p, "  ", style, rtl=rtl)
        for i, text in enumerate(key.split("#")):
            if i:
                _page_field(p, style)
            if text:
                _add_runs(p, [(text, style)], rtl=rtl)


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


def _join_runs(pieces: list[tuple[bool, Runs]]) -> Runs:
    """Concatenates runs, each piece with or without a space before it; equal neighbours merge."""
    out: Runs = []
    for space, runs in pieces:
        for i, (text, style) in enumerate(runs):
            style = replace(style, font=_font(style.font))  # fonts that look the same in Word need no new run
            if space and i == 0 and out:
                out[-1] = (out[-1][0] + " ", out[-1][1])
            if out and out[-1][1] == style:
                out[-1] = (out[-1][0] + text, style)
            else:
                out.append((text, style))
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


def _join_code(lines: list[Line]) -> list[Line]:
    """Code keeps its columns: parts of one line, set apart by wide spaces, come back together."""
    out: list[Line] = []
    for ln in lines:
        prev = out[-1] if out else None
        if prev and _code_line(ln) and _code_line(prev) and abs(ln.bbox[1] - prev.bbox[1]) < 2 and ln.bbox[0] > prev.bbox[2]:
            gap = max(1, round((ln.bbox[0] - prev.bbox[2]) / (0.6 * ln.size)))  # letters of code are 0.6 of its size wide
            style = prev.styled()[-1][1]
            out[-1] = Line(prev.text + " " * gap + ln.text, False, tuple(_box([prev, ln])), prev.size, prev.bold,
                           [*prev.styled(), (" " * gap, style), *ln.styled()])
        else:
            out.append(ln)
    return out


def _join_contents(lines: list[Line]) -> list[Line]:
    """A table of contents: the title and, at the far side, its page number become one line with a tab."""
    out: list[Line] = []
    for ln in lines:
        if LEADER.search(ln.text):
            runs = [(LEADER.sub("\t", text), style) for text, style in ln.styled()]
            text = "".join(t for t, _ in runs)
            if text.count("\t") == 1 and re.search(r"\t\s*[\d٠-٩]*\s*$", text):
                ln = Line(text, ln.rtl, ln.bbox, ln.size, ln.bold, runs)
        out.append(ln)
    for number in [ln for ln in out if re.fullmatch(r"[\d٠-٩]{1,4}", ln.text)]:
        y0, y1 = number.bbox[1], number.bbox[3]
        row = [ln for ln in out if ln is not number and min(y1, ln.bbox[3]) - max(y0, ln.bbox[1]) > 0.6 * (y1 - y0)]
        if len(row) != 1 or not re.search(r"[^\W\d]", row[0].text) or "\t" in row[0].text:
            continue
        title = row[0]
        if (title.bbox[0] - number.bbox[2] if title.rtl else number.bbox[0] - title.bbox[2]) < 2 * number.size:
            continue
        joined = Line(f"{title.text}\t{number.text}", title.rtl, tuple(_box([title, number])), title.size, title.bold,
                      [*title.styled(), ("\t" + number.text, number.styled()[0][1])])
        out[out.index(title)] = joined
        out.remove(number)
    return out


def _all_bold(line: Line) -> bool:
    return all(style.bold for _, style in line.styled())


def _group_paragraphs(lines: list[Line], width: float | None = None, *, page_wide: bool = False) -> list[list[Line]]:
    """
    Joins consecutive lines into paragraphs. A line starts a new one when it is a list item,
    looks different, sits further down, or when its first word would have fitted on the line
    before (so that line ended on purpose). `width` is the room a line had.
    """
    width = width or max((ln.bbox[2] - ln.bbox[0] for ln in lines), default=0)
    edges = (min(ln.bbox[0] for ln in lines), max(ln.bbox[2] for ln in lines)) if lines and page_wide else None
    # Double-spaced text: the closest lines on the page are far apart, and still one paragraph.
    gaps = [b.bbox[1] - a.bbox[3] for a, b in zip(lines, lines[1:]) if b.bbox[1] > a.bbox[3]] if page_wide else []
    spaced = min(gaps, default=0) + 1
    paragraphs: list[list[Line]] = []
    for line in lines:
        if paragraphs:
            prev = paragraphs[-1][-1]
            gap = line.bbox[1] - prev.bbox[3]
            line_width = line.bbox[2] - line.bbox[0]
            word = line_width * len(line.text.split()[0]) / len(line.text)
            room = width - (prev.bbox[2] - prev.bbox[0])
            # An indented paragraph (a list item) has less room: count from where its lines end.
            if edges and abs(line.bbox[2] - prev.bbox[2]) < 3 and prev.rtl:
                room = min(room, prev.bbox[0] - edges[0])
            elif edges and abs(line.bbox[0] - prev.bbox[0]) < 3 and not prev.rtl:
                room = min(room, edges[1] - prev.bbox[2])
            continues = (
                abs(line.size - prev.size) < 1.1
                and not (_all_bold(prev) != _all_bold(line) and prev.styled()[-1][1].bold != line.styled()[0][1].bold)  # a title
                and not _code_line(line) and not _code_line(prev)
                and -0.5 * prev.size < gap < max(0.9 * prev.size, min(spaced, 2 * prev.size))
                and min(line.bbox[2], prev.bbox[2]) > max(line.bbox[0], prev.bbox[0])  # same column
                and "\t" not in line.text and "\t" not in prev.text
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


def _tables(page: pymupdf.Page) -> list:
    """The page's tables; a chart's grid lines are not one."""
    if not hasattr(page, "_tables"):
        try:
            found = list(page.find_tables(paths=_drawings(page)).tables)
        except Exception:  # table detection is best-effort
            found = []
        figures = _figures(page, [pymupdf.Rect(t.bbox) for t in found])
        page._tables = [t for t in found if not any(_inside(f, t.bbox) for f in figures)]
        page._figures = figures
    return page._tables


def _drawings(page: pymupdf.Page) -> list[dict]:
    """The shapes drawn on the page itself (exporters may also leave thousands outside it)."""
    if not hasattr(page, "_shapes"):
        edge = page.rect + (-1, -1, 1, 1)
        page._shapes = [d for d in page.get_drawings() if d["rect"].x1 >= edge.x0 and d["rect"].x0 <= edge.x1
                        and d["rect"].y1 >= edge.y0 and d["rect"].y0 <= edge.y1]
    return page._shapes


def _clusters(rects: list[pymupdf.Rect], tolerance: float) -> list[pymupdf.Rect]:
    """Areas of shapes that touch or nearly touch, flat lines included."""
    areas: list[tuple[float, float, float, float]] = []
    for r in sorted(rects, key=lambda r: r.y0):
        x0, y0, x1, y1 = r
        grew = True
        while grew:
            grew, rest = False, []
            for a in areas:
                if a[0] <= x1 + tolerance and a[2] >= x0 - tolerance and a[1] <= y1 + tolerance and a[3] >= y0 - tolerance:
                    x0, y0, x1, y1 = min(x0, a[0]), min(y0, a[1]), max(x1, a[2]), max(y1, a[3])
                    grew = True
                else:
                    rest.append(a)
            areas = rest
        areas.append((x0, y0, x1, y1))
    return [pymupdf.Rect(a) for a in sorted(areas, key=lambda a: a[1])]


def _page_frame(section, page: pymupdf.Page) -> None:
    """A frame drawn round the cover page."""
    whole = page.rect
    frames = [d for d in _drawings(page) if d["type"] == "s" and d.get("color") and len(d["color"]) == 3
              and 0.85 * whole.width < d["rect"].width < whole.width and 0.85 * whole.height < d["rect"].height < whole.height]
    if not frames:
        return
    outer = max(frames, key=lambda d: d["rect"].get_area())
    borders = OxmlElement("w:pgBorders")
    borders.set(qn("w:offsetFrom"), "page")
    if page.parent.page_count > 1:
        borders.set(qn("w:display"), "firstPage")
    for side in ("top", "left", "bottom", "right"):
        line = OxmlElement(f"w:{side}")
        for name, value in (("val", "double" if len(frames) > 1 else "single"), ("sz", "6"),
                            ("space", str(max(1, min(31, round(outer["rect"].x0))))), ("color", _hex(outer["color"]))):
            line.set(qn(f"w:{name}"), value)
        borders.append(line)
    section._sectPr.insert_element_before(
        borders, "w:lnNumType", "w:pgNumType", "w:cols", "w:formProt", "w:vAlign", "w:noEndnote", "w:titlePg", "w:textDirection", "w:bidi",
        "w:rtlGutter", "w:docGrid")


def _figures(page: pymupdf.Page, tables: list[pymupdf.Rect]) -> list[pymupdf.Rect]:
    """
    Charts and diagrams drawn with lines and shapes. Word can't hold them as text, so their areas
    are kept as pictures. Told from tables and boxes by their curves, slanted lines, or by many
    separate boxes that form no table.
    """
    whole = page.rect.width * page.rect.height
    drawings = [d for d in _drawings(page) if d["rect"].width * d["rect"].height < 0.5 * whole]
    if len(drawings) < 6 or len(drawings) > 20000:
        return []

    def free(d) -> bool:  # neither upright rectangles nor straight up-and-down lines
        return any(i[0] in ("c", "qu") or i[0] == "l" and min(abs(i[1].x - i[2].x), abs(i[1].y - i[2].y)) > 1 for i in d["items"])

    visible = [d for d in drawings if max(d["rect"].width, d["rect"].height) > 5 and (d.get("fill") or d.get("color"))]
    small_text = [ln for ln in lines_on(page) if not CAPTION.match(ln.text)]
    body = _body_size(small_text)
    found: list[pymupdf.Rect] = []
    for area in _clusters([d["rect"] for d in visible], 12):
        inside = [d for d in visible if _inside(area, d["rect"])]
        loose = sum(map(free, inside))
        boxes = [d["rect"] for d in inside if min(d["rect"].width, d["rect"].height) > 10 and d["rect"].get_area() < 0.6 * area.get_area()
                 and not any(_inside(t, d["rect"]) for t in tables)]
        apart = [b for b in boxes if not any(o != b and (o + (-1, -1, 1, 1)).intersects(b) for o in boxes)]  # cells of a table touch
        if area.height < 40 or area.width < 60 or len(inside) < 6:
            continue
        if loose >= 5 and loose >= 0.3 * len(inside) or len(apart) >= 5:
            found.append(pymupdf.Rect(area))
    for i, area in enumerate(found):  # labels around the drawing belong to it
        grew = True
        while grew:
            grew = False
            near = area + (-14, -14, 14, 14)
            for ln in small_text:
                box = pymupdf.Rect(ln.bbox)
                if ln.size <= body * 0.92 and near.intersects(box) and not area.contains(box):
                    area |= box
                    grew = True
        found[i] = area
    merged: list[pymupdf.Rect] = []
    for area in found:
        while hit := next((m for m in merged if m.intersects(area)), None):
            merged.remove(hit)
            area = area | hit
        merged.append(area)
    return merged


def _body_size(lines: list[Line]) -> float:
    """The size most letters are set in."""
    letters: Counter = Counter()
    for ln in lines:
        letters[ln.size] += len(ln.text)
    return letters.most_common(1)[0][0] if letters else 11.0


def _running_lines(pages: list[pymupdf.Page]) -> tuple[dict[int, list[Line]], list[tuple[str, Line]], list[tuple[str, Line]], set[int]]:
    """
    Lines repeated at the same place at the head or foot of most pages, page numbers included.
    Returns them per page, then the header's and the footer's pieces, and the pages that have them.
    """
    seen: dict[tuple, list[tuple[int, Line]]] = {}
    for page in pages:
        tables = [pymupdf.Rect(t.bbox) for t in _tables(page)]
        for ln in lines_on(page):
            foot = ln.bbox[1] > page.rect.height * 0.88
            if not foot and ln.bbox[3] > page.rect.height * 0.1 or any(_inside(t, ln.bbox) for t in tables):
                continue
            text = ln.text.translate(DIGITS)
            total = page.parent.page_count  # "3/10" may be drawn as "310/" in Arabic files
            key = re.sub(rf"(?<!\d){page.number + 1}(?=(?:{total})?(?!\d))", "#", text)
            seen.setdefault((foot, key, round(ln.bbox[1] / 6)), []).append((page.number, ln))
    drop: dict[int, list[Line]] = {}
    parts: tuple[list, list] = ([], [])
    on: set[int] = set()
    for (foot, key, _), hits in seen.items():
        if len(hits) < (2 if "#" in key else 3) or len(hits) < len(pages) / 2:
            continue
        parts[foot].append((key, hits[0][1]))
        for number, ln in hits:
            drop.setdefault(number, []).append(ln)
            on.add(number)
    return drop, *parts, on


def _running_rule(y: float, running: list[Line], page: pymupdf.Page) -> bool:
    """Is a line across the page part of its header or footer?"""
    middle = page.rect.height / 2
    return any(0 <= y - ln.bbox[3] < 12 if ln.bbox[1] < middle else 0 <= ln.bbox[1] - y < 12 for ln in running)


def _running_border(pages: list[pymupdf.Page], running: dict[int, list[Line]], paragraph, *, foot: bool) -> None:
    """The line across the page that sets the header or footer apart."""
    for page in pages:
        for d in _drawings(page):
            box, color = d["rect"], d.get("fill") or d.get("color")
            if (box.height <= 2.5 and box.width > page.rect.width * 0.5 and color and len(color) == 3
                    and (box.y0 > page.rect.height / 2) == foot and _running_rule(box.y0, running.get(page.number, []), page)):
                _border(paragraph, _hex(color), 4, ("top" if foot else "bottom",), "single", max(0.5, box.height))
                return


class _PageWriter:
    """Writes one page's text, tables and pictures, spaced as in the PDF."""

    def __init__(self, doc, page: pymupdf.Page, body_size: float, *, skip: list[Line]):
        self.doc, self.page, self.body_size = doc, page, body_size
        section = doc.sections[0]
        self.left, self.right = section.left_margin.pt, page.rect.width - section.right_margin.pt
        self.cursor = section.top_margin.pt  # how far down the page the text has come
        self.new_page = page.number > 0
        self.last_panel = None
        self.fills, self.rules, self.hairlines = [], [], []
        for d in _drawings(page):
            rect, color = d["rect"], d.get("fill") or d.get("color")
            if color is None or len(color) != 3:
                continue
            if min(rect.width, rect.height) <= 2.5:
                self.hairlines.append((rect, _hex(color)))
            if rect.height <= 2.5 and rect.width > page.rect.width * 0.5:
                self.rules.append((rect.y0, _hex(color)))
            elif d.get("fill") and rect.height > 5 and rect.width > 5 and (d.get("fill_opacity") or 1) > 0.5:
                self.fills.append((rect, _hex(color)))

        tables = _tables(page)
        rects = [pymupdf.Rect(t.bbox) for t in tables]
        figures = page._figures
        solid = rects + figures
        self.rules = [r for r in self.rules if not any(t.y0 - 3 <= r[0] <= t.y1 + 3 for t in solid)]
        dropped = {ln.bbox for ln in skip}
        self.rules = [r for r in self.rules if not _running_rule(r[0], skip, page)]
        lines = [ln for ln in lines_on(page) if not any(_inside(r, ln.bbox) for r in solid) and ln.bbox not in dropped]
        lines = _join_contents(_join_code(lines))
        self._find_bullets(lines, solid)
        self.panels = self._find_panels(solid)
        self.rules = [r for r in self.rules if not any(b.y0 - 3 <= r[0] <= b.y1 + 3 for b, *_ in self.panels)]
        # (box, kind, item), later written top to bottom
        paragraphs = [part for p in _group_paragraphs(lines, page_wide=True) for part in self._split_at_panels(p)]
        self.elements = [(r, "table", t) for t, r in zip(tables, rects)]
        self.elements += [(_box(p), "para", p) for p in paragraphs]
        self.elements += [(area & page.rect, "figure", area) for area in figures]
        # A rule close under a paragraph becomes its border; others stand on their own.
        for y, color in self.rules:
            if not any(self._underlines(y, p[-1].bbox[3]) for p in paragraphs):
                self.elements.append((pymupdf.Rect(self.left, y - 1, self.right, y), "rule", color))
        for info in page.get_image_info(xrefs=True):
            rect = pymupdf.Rect(info["bbox"])
            if info.get("xref") and rect.width > 30 and rect.height > 30 and not any(_inside(f, rect) for f in figures):  # skip decorations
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
                _border(p, item, 1)
                self.cursor = box.y1
            else:
                panel = self._panel(box) if kind == "para" else None
                p = self._paragraph(self.doc, box.y0 - (5 if panel and panel is not self.last_panel else 0))
                self.last_panel = panel
                self._fill(p, kind, item, box, self.left, self.right)
                self.cursor = max(self.cursor, self._bottom(p, kind, item, box))

    def _find_bullets(self, lines: list[Line], solid) -> None:
        """Browsers draw list bullets as little shapes; they become typed ones again."""
        for d in _drawings(self.page):
            dot = d["rect"]
            if not (2 < dot.width < 8 and abs(dot.width - dot.height) < 1.5) or any(_inside(r, dot) for r in solid):
                continue
            y = (dot.y0 + dot.y1) / 2
            for ln in lines:
                x0, y0, x1, y1 = ln.bbox
                gap = dot.x0 - x1 if ln.rtl else x0 - dot.x1
                if y0 < y < y1 and 0 <= gap < 2.5 * ln.size and not BULLET.match(ln.text):
                    ln.runs = [("• ", ln.styled()[0][1]), *ln.styled()]
                    ln.text = "• " + ln.text
                    ln.boxes = [None, None, *ln.boxes]
                    break

    def _backdrop(self, area) -> str:
        """The colour seen behind the text there, whatever was painted over what."""
        _, seen = self.page.get_pixmap(clip=area).color_topusage()
        return "".join(f"{c:02X}" for c in seen[:3])

    def _find_panels(self, solid) -> list[tuple[pymupdf.Rect, str | None, dict]]:
        """Tinted or framed boxes around text: (area, fill, {side: (colour, width, kind)})."""
        panels = []
        shapes = [d for d in _drawings(self.page) if d.get("fill") or d.get("color")]
        for area in _clusters([d["rect"] for d in shapes], 1):
            if (area.height < 14 or area.width < 60 or area.width * area.height > 0.75 * self.page.rect.get_area()
                    or any(_inside(area, t) or _inside(t, area) for t in solid)):
                continue
            fill = self._backdrop(area + (2, 2, -2, -2))
            sides: dict[str, tuple[str, float, str]] = {}
            for d in shapes:
                box, color = d["rect"], _hex(d.get("fill") or d["color"])
                kind = "dashed" if len(d["items"]) > 20 else "single"
                if not _inside(area + (-1, -1, 1, 1), box) or color == fill:
                    continue
                if box.width > 0.9 * area.width and box.height > 0.9 * area.height:  # a frame around everything
                    for side in ("top", "left", "bottom", "right"):
                        sides.setdefault(side, (color, d.get("width") or 0.75, kind))
                elif box.height <= 5 and box.width > 0.8 * area.width:
                    sides["top" if box.y0 - area.y0 < area.height / 2 else "bottom"] = (color, max(0.5, box.height), kind)
                elif box.width <= 5 and box.height > 0.8 * area.height:
                    sides["left" if box.x0 - area.x0 < area.width / 2 else "right"] = (color, max(0.5, box.width), kind)
            tinted = fill != "FFFFFF" or any(_inside(area, rect) and rect.width > 0.8 * area.width for rect, _ in self.fills)
            if tinted or len(sides) == 4:
                panels.append((area, fill, sides))
        return panels

    def _panel(self, box):
        return next((p for p in self.panels if _inside(p[0], box)), None)

    def _split_at_panels(self, lines: list[Line]) -> list[list[Line]]:
        return [list(part) for _, part in groupby(lines, key=lambda ln: id(self._panel(ln.bbox)))]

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
        panel = self._panel(box)
        if panel and p._parent is self.doc._body:
            _, fill, sides = panel
            behind = self._backdrop(box + (-3, 0, 3, 0))  # a panel may have a dark title band
            fill = None if behind == "FFFFFF" else behind
            for side in ("top", "left", "bottom", "right"):  # equal borders of neighbours join into one box
                color, width, line = sides.get(side) or (fill, 0.5, "single")  # the tint also pads the text
                if color:
                    _border(p, color, 4, (side,), line, width)
            if fill:
                _shade_paragraph(p, fill)
            last = not any(kind == "para" and b.y0 > box.y0 and self._panel(b) is panel for b, kind, _ in self.elements)
            return bottom + 5 if last else bottom
        for y, color in self.rules:
            if self._underlines(y, box.y1):
                _border(p, color, y - box.y1)
                return max(bottom, y)
        return bottom

    # -- content ----------------------------------------------------------

    def _fill(self, p, kind: str, item, box, left: float, right: float) -> None:
        """Puts a paragraph's text or a picture into `p`, aligned as it sat between `left` and `right`."""
        middle = (box.x0 + box.x1) / 2
        centered = abs(middle - (left + right) / 2) < max(4, (right - left) * 0.03) and box.width < (right - left) * 0.85
        if kind in ("image", "figure"):
            (self._picture if kind == "image" else self._figure)(p, item, box, right - left)
            p.alignment = (WD_ALIGN_PARAGRAPH.CENTER if centered
                           else WD_ALIGN_PARAGRAPH.LEFT if middle < (left + right) / 2 else WD_ALIGN_PARAGRAPH.RIGHT)
            return

        runs = _join_runs([(True, ln.styled()) for ln in item])
        text = "".join(t for t, _ in runs)
        code = all(map(_code_line, item))
        rtl = _text_rtl(text) and not code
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
        if "\t" in text:
            p.paragraph_format.tab_stops.add_tab_stop(Pt(right - left), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
            start = right - box.x1 if rtl else box.x0 - left  # deeper titles are indented
            if start > 6:
                p.paragraph_format.left_indent = Pt(start)
        elif code:
            p.paragraph_format.left_indent = Pt(max(0, box.x0 - left))
        elif centered:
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

    def _figure(self, p, area, box, room: float) -> None:
        """A chart or diagram, as it looks on the page; its words go to the picture's description."""
        scale = min(1.0, room / box.width)
        png = self.page.get_pixmap(dpi=200, clip=box).tobytes("png")
        shape = p.add_run().add_picture(io.BytesIO(png), width=Pt(box.width * scale), height=Pt(box.height * scale))
        shape._inline.docPr.set("descr", " · ".join(ln.text for ln in lines_on(self.page, box))[:1000])

    # -- pictures beside text ---------------------------------------------

    def _beside(self, i: int, done: set[int]) -> set[int]:
        """Elements standing next to each other around a picture (a cover's two logos and the text between)."""
        rest = [j for j in range(len(self.elements)) if j not in done and self.elements[j][1] in ("para", "image")
                and not self._panel(self.elements[j][0])]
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
        rules, self.rules = self.rules, []
        table = self._new_table(1, len(columns), whole.y0, [b - a for a, b in zip(edges, edges[1:])])
        for cell, col, x0, x1 in zip(table.rows[0].cells, columns, edges, edges[1:]):
            first = cell.paragraphs[0]
            self.cursor = whole.y0
            for box, kind, item in sorted(col, key=lambda e: e[0].y0):
                p = self._paragraph(cell, box.y0, first)
                first = None
                self._fill(p, kind, item, box, x0, x1)
                self.cursor = self._bottom(p, kind, item, box)
            if col[0][1] == "image" and len(col) == 1:  # a logo at the page's edge stays there
                box = col[0][0]
                if box.x0 - self.left < 15:
                    cell.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.LEFT
                elif self.right - box.x1 < 15:
                    cell.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.RIGHT
        self.rules = rules
        self.cursor = whole.y1
        for y, color in rules:  # a rule under the whole band
            if whole.y1 - 2 <= y <= whole.y1 + 16 and not any(k == "rule" and abs(b.y1 - y) < 1 for b, k, _ in self.elements):
                _border(self._line(y - 1), color, 1)
                self.cursor = y

    # -- tables -----------------------------------------------------------

    def _new_table(self, rows: int, cols: int, y: float, widths: list[float]):
        # A table can't have space above it, so an empty line of exactly that height goes first.
        gap = self._paragraph(self.doc, self.cursor)
        gap.paragraph_format.line_spacing = Pt(max(1.0, min((y - self.cursor) * 0.94, 300)))
        _add_run(gap, "", Style(size=1), rtl=False)
        table = self.doc.add_table(rows=rows, cols=cols)
        table.autofit = False
        margins = OxmlElement("w:tblCellMar")  # narrower than Word's own, so words break where they did in the PDF
        for side in ("left", "right"):
            el = OxmlElement(f"w:{side}")
            el.set(qn("w:w"), "70")
            el.set(qn("w:type"), "dxa")
            margins.append(el)
        table._tbl.tblPr.insert_element_before(margins, "w:tblLook")
        for c, width in enumerate(widths):
            table._tbl.tblGrid.gridCol_lst[c].w = Pt(width)  # LibreOffice reads the grid
            for cell in table.columns[c].cells:
                cell.width = Pt(width)  # Word reads the cells
        return table

    def _write_table(self, found, box) -> None:
        inside = lines_on(self.page, box)
        by_line = [[_box_union(map(pymupdf.Rect, part)) for drawn, part in groupby(ln.boxes, key=bool) if drawn] for ln in inside]
        words = [w for ln in by_line for w in ln]
        xs, ys = _grid(found, [(w.x0 + w.x1) / 2 for w in words], [(w.y0 + w.y1) / 2 for w in words])
        columns = list(zip(xs, xs[1:]))
        phrases: list[pymupdf.Rect] = []  # words an ordinary space apart
        for ln, boxes in zip(inside, by_line):
            for i, w in enumerate(sorted(boxes, key=lambda w: w.x0)):
                if i and w.x0 - phrases[-1].x1 < 0.45 * ln.size:
                    phrases[-1] = phrases[-1] | w
                else:
                    phrases.append(w)
        rows = []
        for y0, y1 in zip(ys, ys[1:]):
            here = [w for w in phrases if y0 <= (w.y0 + w.y1) / 2 <= y1]
            spans: list[list[int]] = [[0, 0]]  # first and last column; text across an edge means merged cells
            for c, edge in enumerate(xs[1:-1], 1):
                drawn = any(rect.width < rect.height and abs(rect.x0 - edge) < 3 and rect.y0 < (y0 + y1) / 2 < rect.y1 for rect, _ in self.hairlines)
                if not drawn and any(w.x0 < edge - 2 and w.x1 > edge + 2 for w in here):
                    spans[-1][1] = c
                else:
                    spans.append([c, c])
            cells = [(a, b, lines_on(self.page, (columns[a][0], y0, columns[b][1], y1))) for a, b in spans]
            if any(lines for *_, lines in cells):  # rows with no text are left over from the border boxes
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
            targets = list(row.cells)
            for a, b, lines in cells:
                target = targets[order.index(a)]
                if a != b:
                    target = target.merge(targets[order.index(b)])
                x0, x1 = columns[a][0], columns[b][1]
                area = pymupdf.Rect(x0, y0, x1, y1)
                target.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
                shade = [color for rect, color in self.fills if (rect & area).get_area() > 0.6 * area.get_area()]
                if shade and shade[-1] != "FFFFFF":  # painted last = on top
                    _shade(target, shade[-1])
                first = target.paragraphs[0]
                for para in _group_paragraphs(lines, x1 - x0 - 11):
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

        pages = list(pdf)
        scanned = [is_scanned(p) for p in pages]
        lang = None
        if opts.ocr == "auto" and any(scanned) and tesseract():
            lang = check_languages(opts.lang) if installed_languages() else None

        text_pages = [p for p, s in zip(pages, scanned) if not s]
        # Headers, footers and page numbers become Word's own.
        running, header, footer, numbered = _running_lines(text_pages)
        lines = [ln for p in text_pages for ln in lines_on(p) if ln not in running.get(p.number, [])]
        body_size = _body_size(lines)  # bigger text means a heading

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
        left, right = section.left_margin.pt, first.width - section.right_margin.pt
        section.header_distance = Pt(max(14.0, min((ln.bbox[1] for _, ln in header), default=14.0)))
        if header or footer:
            section.different_first_page_header_footer = 0 not in numbered
        if header:
            _write_running(section.header, header, left, right)
            _running_border(text_pages, running, section.header.paragraphs[0], foot=False)
        if footer:
            section.footer_distance = Pt(max(14.0, first.height - max(ln.bbox[3] for _, ln in footer)))
            _write_running(section.footer, footer, left, right)
            _running_border(text_pages, running, section.footer.paragraphs[0], foot=True)

        if text_pages and text_pages[0].number == 0:
            _page_frame(section, text_pages[0])
        for page, is_scan in zip(pages, scanned):
            if is_scan:
                _write_scanned_page(doc, page, workdir, lang)
            else:
                _PageWriter(doc, page, body_size, skip=running.get(page.number, [])).write()
        if doc.element.body[-2].tag == qn("w:tbl"):  # Word wants a paragraph after the last table
            _add_run(doc.add_paragraph(), "", Style(size=1), rtl=False)

    # Word 2013's layout rules, or Word opens the file in "Compatibility Mode".
    for mode in doc.settings.element.iterfind(".//" + qn("w:compatSetting")):
        if mode.get(qn("w:name")) == "compatibilityMode":
            mode.set(qn("w:val"), "15")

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
