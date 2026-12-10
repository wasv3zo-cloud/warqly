"""
Reading Arabic text out of a PDF in the correct (logical) order.

PDFs store glyphs as positioned shapes, not as sentences. Extracting Arabic
naively gives well-known corruptions:
  * lam-alef ligatures come out reversed ("اإللكترونية" instead of "الإلكترونية"),
  * numbers and Latin words inside Arabic lines land in the wrong place,
  * diacritics attach to the wrong letter, and spaces appear or vanish.

Instead of trusting the stream order, this module rebuilds each line from the
glyph positions: Arabic is read right-to-left by x coordinate, embedded
left-to-right runs (numbers, English words) are flipped back, ligature parts
are re-joined, and spaces are inferred from the gaps between glyphs.
"""
from __future__ import annotations

import unicodedata
from dataclasses import dataclass

ALEFS = "اأإآ"


def is_arabic(c: str) -> bool:
    return "؀" <= c <= "ۿ" or "ݐ" <= c <= "ݿ" or "ﭐ" <= c <= "﻿"


def _strong_ltr(s: str) -> bool:
    return s[0].isascii() and s[0].isalnum()


@dataclass
class Line:
    text: str
    rtl: bool
    bbox: tuple[float, float, float, float]
    size: float
    bold: bool


def _reverse_ltr_runs(seq: list[str]) -> list[str]:
    """In an RTL line sorted right→left, flip back numbers and Latin words (with their %, ., : …)."""
    attach = set("%$°")
    inner = set(".,:/-+ ")
    out: list[str] = []
    i = 0
    while i < len(seq):
        starts_run = _strong_ltr(seq[i]) or (seq[i] in attach and i + 1 < len(seq) and _strong_ltr(seq[i + 1]))
        if not starts_run:
            out.append(seq[i])
            i += 1
            continue
        j = i
        while j < len(seq):
            s = seq[j]
            nxt = seq[j + 1] if j + 1 < len(seq) else ""
            if _strong_ltr(s) or s in attach or (s in inner and nxt and (_strong_ltr(nxt) or nxt in attach)):
                j += 1
            else:
                break
        out.extend(reversed(seq[i:j]))
        i = j
    return out


def line_from_raw(raw_line: dict) -> Line | None:
    """Builds one logical line from a PyMuPDF `rawdict` line."""
    chars = [(ch["c"], ch["bbox"], span["size"], bool(span["flags"] & 16))
             for span in raw_line["spans"] for ch in span["chars"]]
    glyphs = [c for c in chars if not c[0].isspace()]
    if not glyphs:
        return None

    arabic = sum(is_arabic(c) for c, *_ in glyphs)
    latin = sum(c.isascii() and c.isalpha() for c, *_ in glyphs)
    rtl = arabic > latin

    # items: [sort_x, x0, x1, size, text, zero_width, is_mark]
    items: list[list] = []
    pending_alef: str | None = None
    for c, b, size, _ in glyphs:
        is_mark = unicodedata.category(c) == "Mn"
        zero = is_mark or b[2] - b[0] < 0.01
        if zero and c in ALEFS:
            pending_alef = c  # first half of a lam-alef ligature
            continue
        if pending_alef and c == "ل":
            items.append([(b[0] + b[2]) / 2, b[0], b[2], size, "ل" + pending_alef, False, False])
            pending_alef = None
            continue
        if pending_alef:
            items.append([b[0], b[0], b[0], size, pending_alef, True, False])
            pending_alef = None
        x = b[0] if zero else (b[0] + b[2]) / 2
        items.append([x, b[0], b[2], size, c, zero, is_mark])

    # At equal x, a letter comes before its diacritic.
    items.sort(key=lambda k: (-k[0] if rtl else k[0], k[6]))

    seq: list[str] = []
    last_full = None
    for k in items:
        if not k[5] and last_full is not None:
            gap = (last_full[1] - k[2]) if rtl else (k[1] - last_full[2])
            # Zero-width glyphs in between make the gap less reliable: be stricter.
            threshold = 0.18 if seq and seq[-1] == last_full[4] else 0.5
            if gap > threshold * k[3]:
                seq.append(" ")
        seq.append(k[4])
        if not k[5]:
            last_full = k

    if rtl:
        seq = _reverse_ltr_runs(seq)
    # Presentation forms (ﻟﻤ…) look right but break search, sort and spell-check; fold to plain letters.
    text = unicodedata.normalize("NFKC", "".join(seq)).strip()
    if not text:
        return None
    sizes = [round(g[2], 1) for g in glyphs]
    bold = sum(g[3] for g in glyphs) > len(glyphs) / 2
    return Line(text=text, rtl=rtl, bbox=tuple(raw_line["bbox"]), size=max(set(sizes), key=sizes.count), bold=bold)
