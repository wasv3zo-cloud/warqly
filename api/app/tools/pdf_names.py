"""
What a page's own content says its glyphs stand for.

Fonts such as Noto draw "ز" as two shapes, a body and a dot, and neither has a name of its own.
Programs then write the real letters around the shapes: /Span <</ActualText <...>>> BDC … EMC.
MuPDF's drawing trace doesn't show that, so the content stream is read here for it.
"""
from __future__ import annotations

import re

import pymupdf

_TOKEN = re.compile(rb"%[^\r\n]*|<<|>>|<[0-9A-Fa-f\s]*>|/[^\s<>\[\]()/%{}]*|[\[\]{}()]|[^\s<>\[\]()/%{}]+")
_ESCAPE = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"b": b"\b", b"f": b"\f"}


class _Unreadable(Exception):
    pass


def _tokens(data: bytes):
    """Yields (kind, value): "s" strings as bytes, "o" everything else."""
    at = 0
    while m := _TOKEN.search(data, at):
        t, at = m.group(), m.end()
        if t[:1] == b"%":
            continue
        if t == b"(":
            out, depth = bytearray(), 1
            while depth and at < len(data):
                c = data[at:at + 1]
                at += 1
                if c == b"\\":
                    if octal := re.compile(rb"[0-7]{1,3}").match(data, at):
                        out.append(int(octal.group(), 8) & 255)
                        at = octal.end()
                    elif data[at:at + 2] == b"\r\n":
                        at += 2
                    else:
                        c = data[at:at + 1]
                        out += b"" if c in b"\r\n" else _ESCAPE.get(c, c)
                        at += 1
                    continue
                depth += (c == b"(") - (c == b")")
                if depth:
                    out += c
            yield "s", bytes(out)
        elif t[:1] == b"<" and t != b"<<":
            digits = re.sub(rb"\s", b"", t[1:-1])
            yield "s", bytes.fromhex((digits + b"0" * (len(digits) % 2)).decode())
        elif t == b"ID":  # inline picture: skip its bytes
            end = re.compile(rb"\sEI(?=\s|$)").search(data, at)
            at = end.end() if end else len(data)
        else:
            yield "o", t


def _decode(raw: bytes) -> str:
    if raw[:2] == b"\xfe\xff":
        return raw[2:].decode("utf-16-be", "ignore")
    if raw[:3] == b"\xef\xbb\xbf":
        return raw[3:].decode("utf-8", "ignore")
    return raw.decode("latin-1")


def actual_text(page: pymupdf.Page) -> tuple[int, list[tuple[int, int, str]]]:
    """(number of glyphs drawn, [(first glyph, end, the letters they stand for)]), in drawing order."""
    doc, contents = page.parent, page.read_contents()
    forms = {(owner, name): xref for xref, name, owner, _ in page.get_xobjects()}
    if b"ActualText" not in contents and not any(b"ActualText" in (doc.xref_stream(x) or b"") for x in set(forms.values())):
        return 0, []
    width = {}  # bytes per glyph
    for _, _, kind, _, name, encoding, owner in page.get_fonts(full=True):
        width[owner, name] = 1 if kind != "Type0" else 2 if encoding.startswith("Identity") else 0
    count, named = 0, []

    def read(data: bytes, owner: int, depth: int) -> None:
        nonlocal count
        size, fonts, spans, operands = 1, [], [], []
        for kind, t in _tokens(data):
            if kind == "s" or t[:1] in b"/[]<>" or re.match(rb"[-+.\d]", t):
                operands.append((kind, t))
                continue
            if t in (b"Tj", b"TJ", b"'", b'"'):
                shown = sum(len(v) for k, v in operands if k == "s")
                if not size and shown:
                    raise _Unreadable
                count += shown // (size or 1)
            elif t == b"Tf":
                name = next((v[1:].decode("latin-1") for k, v in operands if k == "o" and v[:1] == b"/"), "")
                size = width.get((owner, name), width.get((0, name), 0))
            elif t == b"q":
                fonts.append(size)
            elif t == b"Q" and fonts:
                size = fonts.pop()
            elif t in (b"BDC", b"BMC"):
                values = [v for _, v in operands]
                text = None
                if b"/ActualText" in values and (i := values.index(b"/ActualText") + 1) < len(operands) and operands[i][0] == "s":
                    text = _decode(operands[i][1])
                spans.append((count, text))
            elif t == b"EMC" and spans:
                start, text = spans.pop()
                if text is not None and count > start:
                    named.append((start, count, text))
            elif t == b"Do" and operands and depth < 8:
                form = forms.get((owner, operands[-1][1][1:].decode("latin-1")))
                if form:
                    read(doc.xref_stream(form) or b"", form, depth + 1)
            operands = []

    try:
        read(contents, 0, 0)
    except _Unreadable:
        return 0, []
    return count, sorted(named)
