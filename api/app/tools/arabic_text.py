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
    # Box of the visible glyphs only; `bbox` also covers edge spaces, which hide word gaps
    # between pieces of a line that Word wrote separately.
    ink: tuple[float, float, float, float] | None = None


def _reverse_ltr_runs(seq: list[str]) -> list[str]:
    """In an RTL line sorted right→left, flip back numbers and Latin words (with their %, ., : …)."""
    attach = set("%$°")
    inner = set(".,:/-+ &'")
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
            # Separators stay in the run when Latin follows them, even several in a row (", ").
            k = j
            while k < len(seq) and seq[k] in inner:
                k += 1
            nxt = seq[k] if k < len(seq) else ""
            if _strong_ltr(s) or s in attach or (s in inner and nxt and (_strong_ltr(nxt) or nxt in attach)):
                j += 1
            else:
                break
        run = seq[i:j]
        # Brackets around a Latin run belong to it: "(Shepherd & Yeo, 2003)", not ")…(".
        if out and out[-1] == ")" and j < len(seq) and seq[j] == "(":
            run = [out.pop()] + run + ["("]
            j += 1
        out.extend(reversed(run))
        i = j
    return out


FATHATAN = "\u064b"


def _fix_word_ligatures(glyphs: list) -> list:
    """
    Microsoft Word's PDF export misnames two pieces of Arabic, seen in its Arial output:
    - the alef of a lam-alef ligature comes out as a zero-width fathatan before the lam
      ("واًلستلام" for "والاستلام"); when a zero-width alef follows the lam instead, the
      fathatan is real ("أولاً").
    - a fathatan on a final alef comes out as a zero-width alef ("ثانياا" for "ثانيًا").
    Glyphs are (char, bbox, size, bold); zero-width means the box has no width.
    """
    zero = lambda g: g[1][2] - g[1][0] < 0.01
    out, i = [], 0
    while i < len(glyphs):
        g = glyphs[i]
        nxt = glyphs[i + 1] if i + 1 < len(glyphs) else None
        after = glyphs[i + 2] if i + 2 < len(glyphs) else None
        if g[0] == FATHATAN and zero(g) and nxt and nxt[0] == "ل" and not zero(nxt):
            if after and after[0] in ALEFS and zero(after):  # lam-alef + a real fathatan
                out += [nxt, after, (FATHATAN, after[1], g[2], g[3])]
                i += 3
            else:  # the "fathatan" is the ligature's alef
                out += [("ا", g[1], g[2], g[3]), nxt]
                i += 2
            continue
        if g[0] == "ا" and zero(g) and nxt and nxt[0] == "ا" and not zero(nxt):
            out.append((FATHATAN, g[1], g[2], g[3]))
            i += 1
            continue
        out.append(g)
        i += 1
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
    # Any real Arabic makes the line right-to-left unless Latin clearly dominates: a citation like
    # "النهائي (Shepherd & Yeo, 2003)" has more Latin letters but is still an Arabic sentence.
    rtl = arabic > 0 and arabic * 3 >= latin

    # items: [sort_x, x0, x1, size, text, zero_width, is_mark]
    items: list[list] = []
    pending_alef: str | None = None
    glyphs = _fix_word_ligatures(glyphs)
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
    ink = (min(g[1][0] for g in glyphs), min(g[1][1] for g in glyphs), max(g[1][2] for g in glyphs), max(g[1][3] for g in glyphs))
    return Line(text=text, rtl=rtl, bbox=tuple(raw_line["bbox"]), size=max(set(sizes), key=sizes.count), bold=bold, ink=ink)
