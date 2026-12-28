"""Slides → a handout to print: several slides on a sheet, the first one where the reader starts, with lines for notes."""
from __future__ import annotations

from pathlib import Path
from typing import Literal

import pymupdf
from pydantic import BaseModel

from .base import ServerTool, pdf_pages

A4 = (595.0, 842.0)
MARGIN, GAP, LINE = 28.0, 14.0, 22.0
GREY, FRAME = (0.72, 0.77, 0.75), (0.55, 0.6, 0.58)


class HandoutOptions(BaseModel):
    layout: Literal["four", "two-lines", "three-lines"] = "four"
    rtl: bool = True  # the first slide on the right
    preview: bool = False  # the first sheet only


def _fit(box: pymupdf.Rect, w: float, h: float, top: bool = False) -> pymupdf.Rect:
    k = min(box.width / w, box.height / h)
    x = box.x0 + (box.width - w * k) / 2
    y = box.y0 if top else box.y0 + (box.height - h * k) / 2
    return pymupdf.Rect(x, y, x + w * k, y + h * k)


def _lines(page: pymupdf.Page, box: pymupdf.Rect) -> None:
    y = box.y0 + LINE
    while y <= box.y1:
        page.draw_line((box.x0, y), (box.x1, y), color=GREY, width=0.6)
        y += LINE


def _four(w: float, h: float, rtl: bool) -> tuple[tuple[float, float], list[pymupdf.Rect]]:
    """Two by two, with the sheet turned whichever way shows the slides larger."""
    def cells(W: float, H: float) -> list[pymupdf.Rect]:
        cw, ch = (W - 2 * MARGIN - GAP) / 2, (H - 2 * MARGIN - GAP) / 2
        columns = (1, 0) if rtl else (0, 1)
        return [pymupdf.Rect(x, y, x + cw, y + ch) for y in (MARGIN, MARGIN + ch + GAP)
                for x in (MARGIN + c * (cw + GAP) for c in columns)]
    return max(((size, cells(*size)) for size in (A4, A4[::-1])), key=lambda s: _fit(s[1][0], w, h).width)


def run(inputs: list[Path], workdir: Path, opts: HandoutOptions) -> list[Path]:
    src_path = inputs[0]
    pdf_pages(src_path)
    dest = workdir / f"{src_path.stem}_handout.pdf"
    with pymupdf.open(src_path) as src, pymupdf.open() as out:
        w, h = src[0].rect.width, src[0].rect.height
        W, H = A4
        if opts.layout == "four":
            (W, H), cells = _four(w, h, opts.rtl)
            notes = []
        elif opts.layout == "two-lines":
            tall = (H - 2 * MARGIN - GAP) / 2
            cells = [pymupdf.Rect(MARGIN, y, W - MARGIN, y + tall - 4 * LINE) for y in (MARGIN, MARGIN + tall + GAP)]
            notes = [pymupdf.Rect(MARGIN, _fit(c, w, h, top=True).y1, W - MARGIN, y + tall)
                     for c, y in zip(cells, (MARGIN, MARGIN + tall + GAP))]
        else:
            tall, wide = (H - 2 * MARGIN - 2 * GAP) / 3, (W - 2 * MARGIN) * 0.55
            side = pymupdf.Rect(W - MARGIN - wide, 0, W - MARGIN, 0) if opts.rtl else pymupdf.Rect(MARGIN, 0, MARGIN + wide, 0)
            free = (MARGIN, side.x0 - GAP) if opts.rtl else (side.x1 + GAP, W - MARGIN)
            tops = [MARGIN + i * (tall + GAP) for i in range(3)]
            cells = [pymupdf.Rect(side.x0, y, side.x1, y + tall) for y in tops]
            notes = [pymupdf.Rect(free[0], y, free[1], y + min(tall, _fit(cells[0], w, h).height)) for y in tops]
        for start in range(0, 1 if opts.preview else src.page_count, len(cells)):
            page = out.new_page(width=W, height=H)
            for i, cell in enumerate(cells):
                if start + i >= src.page_count:
                    break
                size = src[start + i].rect
                spot = _fit(cell, size.width, size.height, top=opts.layout != "four")
                page.show_pdf_page(spot, src, start + i)
                page.draw_rect(spot, color=FRAME, width=0.7)
                if notes:
                    _lines(page, notes[i])
        out.save(dest, garbage=3, deflate=True)
    return [dest]


tool = ServerTool(
    slug="slides-handout",
    extensions=(".pdf",),
    max_files=1,
    max_mb=200,
    options=HandoutOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: True,
)
