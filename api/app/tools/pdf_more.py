"""Redact, Compare, PDF → PowerPoint, PDF/A and HTML → PDF (PyMuPDF / Ghostscript)."""
from __future__ import annotations

import difflib
import re
import unicodedata
import subprocess
from pathlib import Path
from urllib.parse import unquote

import pymupdf
from pptx import Presentation
from pptx.util import Emu
from pydantic import BaseModel, Field

from .arabic_text import is_arabic, lines_on
from .base import ServerTool, ToolUserError
from .compress import ghostscript
from .pdf_extra import _open

# ------------------------------------------------------------------ Redact --

PATTERNS = {
    "emails": r"[\w.+-]+@[\w-]+\.[\w.-]+",
    "phones": r"(?:\+?966|0)?5\d{8}|\+?\d[\d -]{8,}\d",
    "ids": r"\b[12]\d{9}\b",  # Saudi national ID / iqama: 10 digits starting 1 or 2
}


class RedactOptions(BaseModel):
    words: str = Field("", max_length=2000)  # one phrase per line or comma
    emails: bool = False
    phones: bool = False
    ids: bool = False


FOLD = str.maketrans("أإآٱىة٠١٢٣٤٥٦٧٨٩", "اااايه0123456789", "ـ")


def _fold(text: str) -> str:
    """Spelling differences that shouldn't hide a word from the search: vowels, hamzas, ة/ه, ى/ي, digits, case."""
    text = unicodedata.normalize("NFKC", text).translate(FOLD).lower()
    return "".join(c for c in text if unicodedata.category(c) != "Mn")


def _find(page: pymupdf.Page, patterns: list[re.Pattern]) -> list[list[pymupdf.Rect]]:
    """For each pattern, the rectangles its matches cover; a match may run over a line end."""
    text, places = [], []  # folded letters, and for each its (line, box)
    for n, line in enumerate(lines_on(page)):
        for c, box in zip(line.text, line.boxes or [line.bbox] * len(line.text)):
            for f in _fold(c):
                text.append(f)
                places.append((n, box))
        text.append("\n")
        places.append((n, None))
    hits = []
    for pattern in patterns:
        rects = []
        for m in pattern.finditer("".join(text)):
            by_line: dict[int, pymupdf.Rect] = {}
            for n, box in places[m.start():m.end()]:
                if box:
                    by_line[n] = by_line.get(n, pymupdf.Rect(box)) | pymupdf.Rect(box)
            rects += by_line.values()
        hits.append(rects)
    return hits


def _redact_unseen(doc: pymupdf.Document, patterns: list[re.Pattern]) -> None:
    """The same words where no page shows them: file details, attachments, bookmarks, links, accessibility text."""
    def hidden(text: str) -> bool:
        return any(p.search(_fold(text)) for p in patterns)

    doc.set_toc([[level, "█████" if hidden(title) else title, page] for level, title, page in doc.get_toc()])
    for page in doc:
        for link in page.get_links():
            if hidden(unquote(link.get("uri") or link.get("file") or "")):
                page.delete_link(link)
    # Images' descriptions and the text copies made for screen readers live in this tree.
    doc.xref_set_key(doc.pdf_catalog(), "StructTreeRoot", "null")
    # The invisible text of scanned pages stays: the search above has already covered it.
    doc.scrub(hidden_text=False, redactions=False, remove_links=False)


def redact(inputs: list[Path], workdir: Path, opts: RedactOptions) -> list[Path]:
    src = inputs[0]
    phrases = [p.strip() for p in re.split(r"[\n,،]", opts.words) if p.strip()]
    if not phrases and not (opts.emails or opts.phones or opts.ids):
        raise ToolUserError("invalidRanges")
    patterns = [re.compile(r"\s+".join(map(re.escape, _fold(p).split()))) for p in phrases]
    patterns += [re.compile(PATTERNS[k]) for k in PATTERNS if getattr(opts, k)]
    found = [0] * len(patterns)
    with _open(src) as doc:
        doc.bake()  # comments and form fields become page content, so the search below sees them too
        if not any(page.get_text().strip() for page in doc):
            raise ToolUserError("noText")
        for page in doc:
            for i, rects in enumerate(_find(page, patterns)):
                found[i] += len(rects)
                for rect in rects:
                    page.add_redact_annot(rect, fill=(0, 0, 0))
            page.apply_redactions()  # removes the text underneath, not just covers it
        if not all(found[:len(phrases)]):  # never let someone think a word is hidden when it isn't
            raise ToolUserError("someNotFound")
        if not any(found):
            raise ToolUserError("nothingFound")
        _redact_unseen(doc, patterns)
        dest = workdir / f"{src.stem}_redacted.pdf"
        doc.save(dest, garbage=4, deflate=True)
    return [dest]


# ----------------------------------------------------------------- Compare --

class CompareOptions(BaseModel):
    pass


def _words(doc: pymupdf.Document) -> list[tuple[int, pymupdf.Rect, str]]:
    words = []
    for page in doc:
        for line in lines_on(page):
            for m in re.finditer(r"\S+", line.text):
                boxes = [pymupdf.Rect(b) for b in line.boxes[m.start():m.end()] if b] or [pymupdf.Rect(line.bbox)]
                whole = boxes[0]
                for box in boxes[1:]:
                    whole |= box
                words.append((page.number, whole, m.group()))
    return words


def compare(inputs: list[Path], workdir: Path, _opts: CompareOptions) -> list[Path]:
    """Side by side, original on the right: removed words red, added words green."""
    old_path, new_path = inputs[0], inputs[1]
    with _open(old_path) as old, _open(new_path) as new:
        a, b = _words(old), _words(new)
        def mark(doc, pno, rect, color):
            page = doc[pno]  # keep the page alive while its annotation is edited
            annot = page.add_highlight_annot(rect)
            annot.set_colors(stroke=color)
            annot.update()

        sm = difflib.SequenceMatcher(None, [w[2] for w in a], [w[2] for w in b], autojunk=False)
        for tag, i1, i2, j1, j2 in sm.get_opcodes():
            if tag in ("delete", "replace"):
                for pno, rect, _ in a[i1:i2]:
                    mark(old, pno, rect, (1, 0.55, 0.55))
            if tag in ("insert", "replace"):
                for pno, rect, _ in b[j1:j2]:
                    mark(new, pno, rect, (0.55, 0.9, 0.6))
        old.bake()  # highlights become page content, so show_pdf_page keeps them
        new.bake()
        out = pymupdf.open()
        for i in range(max(old.page_count, new.page_count)):
            lw = new[i].rect.width if i < new.page_count else old[i].rect.width
            rw = old[i].rect.width if i < old.page_count else lw
            h = max(d[i].rect.height for d in (old, new) if i < d.page_count)
            page = out.new_page(width=lw + rw + 20, height=h)
            if i < new.page_count:
                page.show_pdf_page(pymupdf.Rect(0, 0, lw, h), new, i)
            if i < old.page_count:
                page.show_pdf_page(pymupdf.Rect(lw + 20, 0, lw + 20 + rw, h), old, i)
            page.draw_line((lw + 10, 0), (lw + 10, h), color=(0.7, 0.7, 0.7))
        dest = workdir / f"{new_path.stem}_compare.pdf"
        out.save(dest, garbage=3, deflate=True)
    return [dest]


# ---------------------------------------------------------- PDF → PowerPoint --

class PptxOptions(BaseModel):
    pass


def to_pptx(inputs: list[Path], workdir: Path, _opts: PptxOptions) -> list[Path]:
    # shortcut: each page becomes a picture slide, not editable text; upgrade when users ask to edit slides
    src = inputs[0]
    prs = Presentation()
    with _open(src) as doc:
        first = doc[0].rect
        prs.slide_width = Emu(int(first.width * 12700))
        prs.slide_height = Emu(int(first.height * 12700))
        for page in doc:
            img = workdir / f"p{page.number}.png"
            page.get_pixmap(dpi=150).save(img)
            slide = prs.slides.add_slide(prs.slide_layouts[6])
            slide.shapes.add_picture(str(img), 0, 0, prs.slide_width, prs.slide_height)
    dest = workdir / f"{src.stem}.pptx"
    prs.save(dest)
    return [dest]


# ------------------------------------------------------------------- PDF/A --

class PdfaOptions(BaseModel):
    pass


def to_pdfa(inputs: list[Path], workdir: Path, _opts: PdfaOptions) -> list[Path]:
    src = inputs[0]
    dest = workdir / f"{src.stem}_pdfa.pdf"
    gs = ghostscript()
    if not gs:
        raise ToolUserError("toolUnavailable")
    cmd = [gs, "-dPDFA=2", "-dBATCH", "-dNOPAUSE", "-dSAFER", "-dQUIET", "-sDEVICE=pdfwrite",
           "-sColorConversionStrategy=RGB", "-dPDFACompatibilityPolicy=1", f"-sOutputFile={dest}", str(src)]
    try:
        subprocess.run(cmd, check=True, capture_output=True, stdin=subprocess.DEVNULL, timeout=300)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        raise ToolUserError("convertFailed") from exc
    return [dest]


# ------------------------------------------------------------- HTML → PDF --

class HtmlOptions(BaseModel):
    pass


ARABIC_FONTS = [Path("C:/Windows/Fonts/tahoma.ttf"), Path("C:/Windows/Fonts/arial.ttf"),
                Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")]


def _rtl_lists(story: pymupdf.Story) -> None:
    """MuPDF draws list markers on the left even in Arabic; write them into the text instead."""
    item = story.body.find("li", None, None)
    while item:
        number, sibling = 1, item.previous
        while sibling:
            number, sibling = number + (sibling.tagname == "li"), sibling.previous
        marker = story.body.create_text_node(f"{number}. " if item.parent.tagname == "ol" else "• ")
        if item.first_child:
            item.first_child.insert_before(marker)
        else:
            item.append_child(marker)
        item = item.find_next("li", None, None)


def html_to_pdf(inputs: list[Path], workdir: Path, _opts: HtmlOptions) -> list[Path]:
    src = inputs[0]
    html = src.read_text(encoding="utf-8", errors="replace")
    dest = workdir / f"{src.stem}.pdf"
    archive = pymupdf.Archive(str(src.parent))
    css = ""
    font = next((f for f in ARABIC_FONTS if f.exists()), None)
    if font:  # MuPDF's built-in fallback lacks some Arabic letters
        archive.add(pymupdf.Archive(str(font.parent)))
        css = f"@font-face {{font-family: ar; src: url({font.name});}} body {{font-family: ar, sans-serif;}}"
    words = re.sub(r"<(script|style)\b.*?</\1>|<[^>]+>", " ", html, flags=re.S | re.I)
    rtl = sum(map(is_arabic, words)) > sum(c.isascii() and c.isalpha() for c in words)
    if rtl:
        css += " ul, ol {list-style-type: none; margin-left: 0; margin-right: 18px; padding: 0;}"
    story = pymupdf.Story(html, user_css=css, archive=archive)
    if rtl:
        _rtl_lists(story)
    draft = workdir / "draft.pdf"  # Windows keeps this file locked while `writer` lives, so save elsewhere
    writer = pymupdf.DocumentWriter(str(draft))
    box = pymupdf.paper_rect("a4") + (40, 40, -40, -40)
    more = True
    while more:
        dev = writer.begin_page(pymupdf.paper_rect("a4"))
        more, _ = story.place(box)
        story.draw(dev)
        writer.end_page()
    writer.close()
    with pymupdf.open(draft) as doc:  # embed only the letters used, not the whole system font
        doc.subset_fonts()
        doc.ez_save(dest)
    return [dest]


redact_tool = ServerTool(slug="redact-pdf", extensions=(".pdf",), max_files=1, max_mb=100,
                         options=RedactOptions, run=redact, is_available=lambda: True)  # type: ignore[arg-type]
compare_tool = ServerTool(slug="compare-pdf", extensions=(".pdf",), max_files=2, max_mb=50,
                          options=CompareOptions, run=compare, is_available=lambda: True)  # type: ignore[arg-type]
pptx_tool = ServerTool(slug="pdf-to-pptx", extensions=(".pdf",), max_files=1, max_mb=100,
                       options=PptxOptions, run=to_pptx, is_available=lambda: True)  # type: ignore[arg-type]
pdfa_tool = ServerTool(slug="pdf-to-pdfa", extensions=(".pdf",), max_files=1, max_mb=100,
                       options=PdfaOptions, run=to_pdfa, is_available=lambda: ghostscript() is not None)  # type: ignore[arg-type]
html_tool = ServerTool(slug="html-to-pdf", extensions=(".html", ".htm"), max_files=1, max_mb=20,
                       options=HtmlOptions, run=html_to_pdf, is_available=lambda: True)  # type: ignore[arg-type]
