"""
Reading Arabic text out of a PDF in the correct (logical) order.

A PDF stores drawn shapes at positions, not sentences, and every program names the shapes its own
way: Word calls some lam-alefs "lam + fathatan", Chrome and LibreOffice draw a letter's vowel
separately or give the letter no width, brackets are named by meaning or by shape. So:

  0. where the file spells out what a group of glyphs means, that is used (`pdf_names`);
  1. every other drawn glyph is taken from MuPDF's drawing trace, which knows its true width and which
     letters one glyph stands for ("ﻻ" = ل + ا, "ﷲ" …);
  2. glyphs without width (vowels, the alef half of a lam-alef) join the letter they sit on;
  3. each line is read from right to left, and embedded left-to-right runs (numbers, Latin
     words) are turned back, following the bidirectional rules in reverse.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from itertools import groupby

import pymupdf

from .pdf_names import actual_text

ALEFS = "اأإآ"
FATHATAN = "\u064b"


def is_arabic(c: str) -> bool:
    return "؀" <= c <= "ۿ" or "ݐ" <= c <= "ݿ" or "ﭐ" <= c <= "﻿"


def _is_mark(c: str) -> bool:
    return unicodedata.category(c) == "Mn"


@dataclass(frozen=True)
class Style:
    """How a stretch of text looks in the PDF."""
    bold: bool = False
    italic: bool = False
    size: float = 11.0
    color: int = 0
    font: str = ""


@dataclass
class Line:
    text: str
    rtl: bool
    bbox: tuple[float, float, float, float]
    size: float
    bold: bool
    # `text` cut where the style changes, e.g. a bold label followed by plain text.
    runs: list[tuple[str, Style]] = field(default_factory=list)
    # Where each letter of `text` is drawn: (x0, y0, x1, y1); None for spaces between words.
    boxes: list[tuple[float, float, float, float] | None] = field(default_factory=list)

    def styled(self) -> list[tuple[str, Style]]:
        return self.runs or [(self.text, Style(bold=self.bold, size=self.size))]


@dataclass
class Glyph:
    text: str  # the letters it stands for, in reading order
    x0: float
    x1: float
    y0: float
    y1: float
    base: float  # baseline
    style: Style
    sure: bool = False  # the file itself spells out these letters: nothing to work out

    @property
    def middle(self) -> float:
        return (self.x0 + self.x1) / 2


# -------------------------------------------------------------- 1. glyphs --

def _style(span: dict) -> Style:
    font = span["font"].split("+")[-1]  # "ABCDEF+Arial-BoldMT" → "Arial-BoldMT"
    name = font.lower()
    color = span["color"] or (0,)
    if len(color) == 4:  # CMYK
        color = [(1 - c) * (1 - color[3]) for c in color[:3]]
    elif len(color) != 3:
        color = [color[0]] * 3
    r, g, b = (round(max(0, min(1, c)) * 255) for c in color)
    return Style(
        bold=bool(span["flags"] & pymupdf.TEXT_FONT_BOLD) or "bold" in name,
        italic=bool(span["flags"] & pymupdf.TEXT_FONT_ITALIC) or "italic" in name or "oblique" in name,
        size=round(span["size"] * 2) / 2, color=r << 16 | g << 8 | b, font=font,
    )


def _drawn(page: pymupdf.Page) -> list[Glyph]:
    glyphs: list[Glyph] = []
    trace = page.get_texttrace()
    drawn, named = actual_text(page)
    if drawn != sum(ch[1] != -1 for span in trace for ch in span["chars"]):
        named = []  # not the glyphs we see: don't guess
    spelled: dict[int, tuple[int, str]] = {}  # glyph → the first glyph of its group, the group's letters
    for start, end, text in named:
        if start not in spelled and text.strip():
            spelled.update(dict.fromkeys(range(start, end), (start, text)))
    n, group, group_at = -1, None, -1
    for span in trace:
        level = abs(span["dir"][1]) <= 0.1  # slanted or vertical text: see `lines_on`
        style = _style(span)
        for code, gid, origin, box in span["chars"]:
            n += gid != -1
            if not level:
                continue
            if n in spelled:
                if gid == -1:
                    continue
                start, text = spelled[n]
                if group_at != start:
                    group, group_at = Glyph(text, box[0], box[2], box[1], box[3], origin[1], style, True), start
                    glyphs.append(group)
                elif box[2] - box[0] >= 0.01:  # the letter's body; its dots have no width
                    empty = group.x1 - group.x0 < 0.01
                    group.x0, group.x1 = (box[0], box[2]) if empty else (min(group.x0, box[0]), max(group.x1, box[2]))
                    group.y0, group.y1, group.base = (box[1], box[3], origin[1]) if empty else (group.y0, group.y1, group.base)
                elif group.x1 - group.x0 < 0.01:  # so far only dots: stand where the body, drawn last, stands
                    group.x0 = group.x1 = box[0]
                    group.y0, group.y1, group.base = box[1], box[3], origin[1]
                continue
            c = "" if code in (0, 0xFFFD) else chr(code)
            if gid == -1 and glyphs:  # one more letter of the glyph before
                glyphs[-1].text += c
            else:
                glyphs.append(Glyph(c, box[0], box[2], box[1], box[3], origin[1], style))
    for g in glyphs:  # presentation forms (ﻟﻤ…) → plain letters, or search and spell-check break
        g.text = unicodedata.normalize("NFKC", g.text)
        g.text = g.text.strip() or (" " if g.text else "")
    return glyphs


def _loose_letters(page: pymupdf.Page) -> list[tuple[float, float, str]]:
    """Letters and vowels as MuPDF's text layer knows them; some programs draw them with nameless glyphs."""
    raw = page.get_text("rawdict", flags=pymupdf.TEXTFLAGS_RAWDICT & ~pymupdf.TEXT_PRESERVE_IMAGES)
    return [(ch["bbox"][0], ch["origin"][1], ch["c"]) for block in raw["blocks"] for line in block.get("lines", [])
            for span in line["spans"] for ch in span["chars"] if ch["bbox"][2] - ch["bbox"][0] < 0.01 and not ch["c"].isspace()]


# ------------------------------------------- 2. glyphs drawn on a letter --

def _add_mark(g: Glyph, x: float, mark: str) -> None:
    """Puts a vowel after the letter it is drawn on."""
    if mark in g.text:
        return
    letters = [i for i, c in enumerate(g.text) if not _is_mark(c)]
    n = min(len(letters) - 1, max(0, int((g.x1 - x) / max(g.x1 - g.x0, 0.01) * len(letters))))
    at = letters[n] + 1
    while at < len(g.text) and _is_mark(g.text[at]):
        at += 1
    g.text = g.text[:at] + mark + g.text[at:]


def _attach(glyphs: list[Glyph], loose: list[tuple[float, float, str]]) -> list[Glyph]:
    """
    Joins glyphs that have no width to the letter they belong to: programs draw them right
    before that letter. (Position alone is no guide, a vowel often hangs over the next letter.)
    """
    out: list[Glyph] = []
    waiting: list[Glyph] = []
    for g in glyphs:
        if g.x1 - g.x0 < 0.01:
            waiting.append(g)
            continue
        reach = 0.5 * g.style.size
        if not g.text:
            g.text = next((c for x, y, c in loose if g.x0 <= x <= g.x1 and abs(y - g.base) < 1 and not _is_mark(c)), "")
        # A letter drawn without width of its own (half of a lam-alef, a lam under an alef) reads after this one.
        letters = [z for z in waiting if is_arabic(z.text[:1]) and not _is_mark(z.text[0]) and abs(z.base - g.base) < reach
                   and (z.sure or z.text not in ALEFS) and abs(z.x0 - g.x0) < 0.1 * g.style.size]
        waiting = [z for z in waiting if z not in letters]
        if g.sure:
            for z in waiting:  # vowels drawn apart from it
                if _is_mark(z.text[:1]) and g.x0 - reach <= z.x0 <= g.x1 + reach and abs(z.base - g.base) < reach:
                    for c in z.text:
                        _add_mark(g, z.x0, c)
            alefs = [z for z in waiting if z.text and z.text in ALEFS and "ل" in g.text and abs(z.x0 - g.x0) < 0.1]
            g.text += "".join(z.text for z in reversed(alefs + letters))
            waiting = []
            out.append(g)
            continue
        mine = [z for z in waiting if g.x0 - reach <= z.x0 <= g.x1 + reach and abs(z.base - g.base) < reach]
        waiting = []
        if g.text and is_arabic(g.text[0]):
            alef = next((z.text for z in mine if z.text and z.text in ALEFS and abs(z.x0 - g.x0) < 0.1), "")
            if g.text == "ل" + FATHATAN and not alef:  # Word's name for one of its lam-alefs
                g.text = "لا"
            named = [c for c in g.text if _is_mark(c)]
            # LibreOffice names a letter's shape after its first use, vowel included, even where
            # no vowel is drawn: only drawn ones count.
            g.text = "".join(c for c in g.text if not _is_mark(c))
            if alef and "ل" in g.text and not any(a in g.text for a in ALEFS):
                g.text += alef  # the alef half of a lam-alef, at the lam's left edge
                mine = [z for z in mine if z.text != alef or abs(z.x0 - g.x0) >= 0.1]
            for z in mine:
                marks = [c for c in z.text if _is_mark(c)]
                if not marks and z.text == "ا":  # Word's fathatan, misnamed
                    marks = [FATHATAN]
                near = [c for x, y, c in loose if _is_mark(c) and abs(x - z.x0) < 0.2 and abs(y - z.base) < 1]
                for c in marks or near or named:
                    _add_mark(g, z.x0, c)
        g.text += "".join(z.text for z in reversed(letters))
        if g.text:
            g.text = unicodedata.normalize("NFKC", g.text) if len(g.text) > 1 else g.text  # vowels in standard order
            out.append(g)
    return out


# --------------------------------------------------------------- 3. lines --

Token = tuple[str, Style, "tuple[float, float, float, float] | None"]  # text, look, place


def _kind(text: str) -> str:
    """R = Arabic, L = Latin, N = digit, "" = neutral."""
    for c in text:
        if c.isdigit():
            return "N"
        if is_arabic(c):
            return "R"
        if c.isalpha():
            return "L"
    return ""


def _run_end(kinds: list[str], texts: list[str], i: int) -> int:
    """Where the left-to-right run that starts at `i` ends, in a line read right→left."""
    end, depth, latin, j = i, 0, False, i
    while j < len(kinds) and kinds[j] != "R":
        if kinds[j]:
            latin |= kinds[j] == "L"
            j += 1
            if not depth:
                end = j
            continue
        c = texts[j]
        if c in ")]":  # a bracket named by its shape: part of the run together with its mate
            if end > i and not latin:
                break
            depth += 1
        elif c in "([":
            if not depth:
                break
            depth -= 1
            if not depth:
                end = j + 1
        elif not depth:
            k = j
            while k < len(kinds) and not kinds[k] and texts[k] not in "()[]":
                k += 1
            following = kinds[k] if k < len(kinds) else ""
            if following not in ("L", "N") and not (latin and k < len(kinds) and texts[k] in ")]"):
                break
            if following == "N" and not latin and end > i and (k - j > 1 or c not in ".,:/-"):
                break  # two separate numbers
        j += 1
    return max(end, i + 1)


def _logical(tokens: list[Token]) -> list[Token]:
    """Right→left reading order → logical order: numbers and Latin runs are turned back."""
    kinds, texts = [_kind(t[0]) for t in tokens], [t[0] for t in tokens]
    out: list[Token] = []
    i = 0
    while i < len(tokens):
        after = kinds[i + 1] if i + 1 < len(tokens) else ""
        starts = kinds[i] in ("L", "N") or (texts[i] in "%$°€" and after == "N") or (texts[i] in ")]" and after in ("L", "N"))
        j = _run_end(kinds, texts, i) if starts and kinds[i] else i + 1
        if starts and not kinds[i]:
            j = _run_end(kinds, texts, i if texts[i] in ")]" else i + 1)
        out.extend(reversed(tokens[i:j]))
        i = j
    return out


def _face_brackets(tokens: list[Token]) -> None:
    """In right order a bracket opens before it closes; swap pairs that were named by their shape."""
    pending: list[int] = []
    open_at: list[int] = []
    for i, (t, *_) in enumerate(tokens):
        if t in "([" and t:
            if pending:
                j = pending.pop()
                tokens[i], tokens[j] = (tokens[j][0], *tokens[i][1:]), (tokens[i][0], *tokens[j][1:])
            else:
                open_at.append(i)
        elif t in ")]" and t:
            if open_at:
                open_at.pop()
            else:
                pending.append(i)


def _line(glyphs: list[Glyph], arabic_page: bool) -> Line | None:
    """One line of text from its glyphs, spaces included."""
    ink = sorted((g for g in glyphs if g.text != " "), key=lambda g: g.middle)
    if not ink:
        return None
    letters = "".join(g.text for g in ink)
    arabic = sum(is_arabic(c) and not c.isdigit() for c in letters)
    latin = sum(c.isalpha() and not is_arabic(c) for c in letters)
    # Any real Arabic makes the line right-to-left unless Latin clearly dominates: a citation like
    # "النهائي (Shepherd & Yeo, 2003)" has more Latin letters but is still an Arabic sentence.
    # A full stop at the left end shows the same of a line with Latin words only: ".archives" is "archives.".
    rtl = arabic * 3 >= latin if arabic else arabic_page and (not latin or ink[0].text in tuple(".,،؛:"))

    spaces = [g.middle for g in glyphs if g.text == " "]
    tokens: list[Token] = []
    for before, g in zip([None, *ink], ink):
        if before:
            gap, size = g.x0 - before.x1, g.style.size
            real = any(before.middle < x < g.middle for x in spaces)
            if gap > (0.3 if spaces else 0.18) * size or (real and (gap > 0.05 * size or g.sure or before.sure)):
                tokens.append((" ", before.style, None))
        tokens.append((g.text, g.style, (g.x0, g.y0, g.x1, g.y1)))

    if rtl:
        tokens = _logical(tokens[::-1])
        _face_brackets(tokens)
    elif arabic:  # an Arabic phrase inside a Latin line
        where = [i for i, t in enumerate(tokens) if _kind(t[0]) == "R"]
        a, b = where[0], where[-1] + 1
        tokens[a:b] = _logical(tokens[a:b][::-1])

    for i, (t, *rest) in enumerate(tokens):  # "اً" → "ًا", the usual spelling
        if t == "ا" + FATHATAN and i and is_arabic(tokens[i - 1][0][-1]):
            tokens[i - 1] = (tokens[i - 1][0] + FATHATAN, *tokens[i - 1][1:])
            tokens[i] = ("ا", *rest)
        else:
            tokens[i] = (re.sub(f"([{ALEFS}]){FATHATAN}", FATHATAN + r"\1", t) if len(t) > 2 else t, *rest)
    runs = [("".join(t[0] for t in part), style)
            for style, part in groupby(tokens, key=lambda token: token[1])]
    sizes = [g.style.size for g in ink]
    return Line(
        text="".join(t for t, _ in runs), rtl=rtl, runs=runs, boxes=[box for t, _, box in tokens for _ in t],
        bbox=(ink[0].x0, min(g.y0 for g in ink), max(g.x1 for g in ink), max(g.y1 for g in ink)),
        size=max(set(sizes), key=sizes.count), bold=sum(g.style.bold for g in ink) > len(ink) / 2,
    )


def lines_on(page: pymupdf.Page, clip=None) -> list[Line]:
    """The page's lines (or those inside `clip`), top to bottom."""
    cached = getattr(page, "_glyphs", None)
    if cached is None:
        glyphs = _attach(_drawn(page), _loose_letters(page))
        letters = "".join(g.text for g in glyphs)
        arabic = sum(map(is_arabic, letters)) > sum(c.isascii() and c.isalpha() for c in letters)
        slanted = [
            Line("".join(ch["c"] for s in ln["spans"] for ch in s["chars"]).strip(), False, tuple(ln["bbox"]), ln["spans"][0]["size"], False)
            for block in page.get_text("rawdict", flags=pymupdf.TEXTFLAGS_RAWDICT & ~pymupdf.TEXT_PRESERVE_IMAGES)["blocks"]
            for ln in block.get("lines", []) if abs(ln["dir"][1]) > 0.1
        ]
        cached = page._glyphs = (glyphs, arabic, [ln for ln in slanted if ln.text])
    glyphs, arabic_page, slanted = cached
    if clip is not None:
        clip = pymupdf.Rect(clip)
        glyphs = [g for g in glyphs if clip.x0 <= g.middle <= clip.x1 and clip.y0 <= (g.y0 + g.y1) / 2 <= clip.y1]
        slanted = [ln for ln in slanted if clip.contains(pymupdf.Rect(ln.bbox))]

    rows: list[list[Glyph]] = []
    for g in sorted(glyphs, key=lambda g: g.base):
        if rows and g.base - rows[-1][-1].base < 0.25 * g.style.size:
            rows[-1].append(g)
        else:
            rows.append([g])
    lines = []
    for row in rows:
        row.sort(key=lambda g: g.x0)
        parts: list[list[Glyph]] = []
        reach = 0.0
        for g in row:
            twin = parts and any(o.text == g.text and abs(o.x0 - g.x0) < 0.08 * g.style.size for o in parts[-1][-3:])
            if twin and g.text != " ":  # drawn twice to look bold
                continue
            if parts and (g.text == " " or g.x0 - reach < 2 * g.style.size):
                parts[-1].append(g)
            else:
                parts.append([g])
            if g.text != " ":
                reach = max(reach, g.x1) if len(parts[-1]) > 1 else g.x1
        lines += filter(None, (_line(part, arabic_page) for part in parts))
    return lines + slanted
