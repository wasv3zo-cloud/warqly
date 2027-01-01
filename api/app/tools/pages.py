"""Merge files, and remove, extract or reorder pages. Bookmarks, links and form fields stay with their pages."""
from __future__ import annotations

import re
from pathlib import Path

import pymupdf
from pydantic import BaseModel, Field

from .base import ServerTool, ToolUserError


def _open(src: Path) -> pymupdf.Document:
    try:
        doc = pymupdf.open(src, filetype="pdf")
    except Exception as exc:
        raise ToolUserError("wrongType") from exc
    if doc.needs_pass:
        raise ToolUserError("encrypted")
    if not doc.page_count:
        raise ToolUserError("wrongType")
    return doc


def set_bookmarks(doc: pymupdf.Document, toc: list[list]) -> None:
    """Writes bookmarks; one whose parent is gone moves up, as a level may not be skipped."""
    fixed, last = [], 0
    for level, title, page in toc:
        last = min(level, last + 1)
        fixed.append([last, title, page])
    doc.set_toc(fixed)


def parse_pages(text: str, count: int) -> set[int]:
    """"1, 3-5" → {0, 2, 3, 4}. Digits may be Arabic, and so may the comma."""
    text = re.sub(r"[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", text)
    chosen: set[int] = set()
    for part in filter(None, re.split("[,،؛]", text)):
        m = re.fullmatch(r"(\d{1,9})(?:[-–—](\d{1,9}))?", part)
        first, last = (int(m[1]), int(m[2] or m[1])) if m else (0, 0)
        if not 1 <= first <= last <= count:
            raise ToolUserError("invalidRanges")
        chosen.update(range(first - 1, last))
    return chosen


def _keep(src: Path, dest: Path, choose) -> list[Path]:
    """Writes the pages `choose(count)` lists as (index, turn), and nothing of the others."""
    with _open(src) as doc:
        pages = choose(doc.page_count)
        if not pages or any(not 0 <= index < doc.page_count for index, _ in pages):
            raise ToolUserError("invalidRanges")
        place = {index + 1: n + 1 for n, (index, _) in reversed(list(enumerate(pages)))}
        toc = sorted(([level, title, place[page]] for level, title, page in doc.get_toc() if page in place), key=lambda b: b[2])
        with pymupdf.open() as out:  # a new file: whatever the pages left behind said stays out of it
            start, far = 0, []  # far: links to a page copied in another part, which would be dropped
            while start < len(pages):  # neighbours are copied together, so links between them hold
                end = start + 1
                while end < len(pages) and pages[end][0] == pages[end - 1][0] + 1:
                    end += 1
                for n in range(start, end):
                    far += [(n, link) for link in doc[pages[n][0]].get_links() if link["kind"] == pymupdf.LINK_GOTO
                            and link["page"] + 1 in place and not start < place[link["page"] + 1] <= end]
                out.insert_pdf(doc, from_page=pages[start][0], to_page=pages[end - 1][0], final=end == len(pages))
                start = end
            for n, link in far:
                out[n].insert_link({"kind": pymupdf.LINK_GOTO, "from": link["from"], "page": place[link["page"] + 1] - 1, "to": link["to"]})
            for page, (_, turn) in zip(out, pages):
                if turn:
                    page.set_rotation((page.rotation + turn) % 360)
            set_bookmarks(out, toc)
            out.save(dest, garbage=3, deflate=True)
    return [dest]


class PagesOptions(BaseModel):
    pages: str = Field(max_length=5000)


class Placed(BaseModel):
    index: int
    rotate: int = 0


class OrganizeOptions(BaseModel):
    pages: list[Placed] = Field(max_length=20000)


def remove(inputs: list[Path], workdir: Path, opts: PagesOptions) -> list[Path]:
    def rest(count: int):
        gone = parse_pages(opts.pages, count)
        return [(i, 0) for i in range(count) if i not in gone]
    return _keep(inputs[0], workdir / f"{inputs[0].stem}_edited.pdf", rest)


def extract(inputs: list[Path], workdir: Path, opts: PagesOptions) -> list[Path]:
    return _keep(inputs[0], workdir / f"{inputs[0].stem}_extracted.pdf", lambda count: [(i, 0) for i in sorted(parse_pages(opts.pages, count))])


def organize(inputs: list[Path], workdir: Path, opts: OrganizeOptions) -> list[Path]:
    return _keep(inputs[0], workdir / f"{inputs[0].stem}_organized.pdf", lambda _count: [(p.index, p.rotate) for p in opts.pages])


class MergeOptions(BaseModel):
    pass


def merge(inputs: list[Path], workdir: Path, _opts: MergeOptions) -> list[Path]:
    """In the order given (the quick menu sorts by file name)."""
    dest, toc = workdir / "merged.pdf", []
    with pymupdf.open() as out:
        for src in inputs:
            with _open(src) as doc:
                toc += [[level, title, page + out.page_count if page > 0 else page] for level, title, page in doc.get_toc()]
                out.insert_pdf(doc)
        set_bookmarks(out, toc)
        out.save(dest, garbage=3, deflate=True)
    return [dest]


def _tool(slug: str, run, options, **limits) -> ServerTool:
    return ServerTool(slug=slug, extensions=(".pdf",), options=options, run=run, is_available=lambda: True, **{"max_files": 1, "max_mb": 500, **limits})


merge_tool = _tool("merge-pdf", merge, MergeOptions, max_files=50)
remove_tool = _tool("remove-pages", remove, PagesOptions)
extract_tool = _tool("extract-pages", extract, PagesOptions)
organize_tool = _tool("organize-pdf", organize, OrganizeOptions)
