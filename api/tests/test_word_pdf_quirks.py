"""Regressions from a Word-exported Arabic assignment: see pdf_to_word / arabic_text."""
from types import SimpleNamespace

from app.tools.arabic_text import FATHATAN, Line, _fix_word_ligatures, _reverse_ltr_runs
from app.tools.pdf_to_word import _grid, _join_fragments


def g(c, x0, x1):
    return (c, (x0, 0, x1, 10), 12, False)


def text(glyphs):
    return "".join(c for c, *_ in glyphs)


def test_lam_alef_named_as_fathatan():
    # "والاستلام": Word names the ligature's alef as a zero-width fathatan before the lam.
    out = _fix_word_ligatures([g("و", 491, 497), g("ا", 489, 491.9), g(FATHATAN, 489.3, 489.3), g("ل", 483, 489.3)])
    assert text(out) == "واال"  # alef + (alef, lam) → the line builder joins "ا"+"ل" into "لا"


def test_real_fathatan_after_lam_alef():
    # "أولاً": fathatan, lam, then a zero-width alef → lam, alef, fathatan.
    out = _fix_word_ligatures([g(FATHATAN, 532.8, 532.8), g("ل", 526.5, 532.8), g("ا", 529.3, 529.3)])
    assert text(out) == "لا" + FATHATAN


def test_fathatan_named_as_alef():
    # "ثانيًا": a zero-width alef before the final alef is the fathatan.
    out = _fix_word_ligatures([g("ي", 527.9, 531.4), g("ا", 527.9, 527.9), g("ا", 524.9, 528)])
    assert text(out) == "ي" + FATHATAN + "ا"


def test_latin_citation_in_arabic_line():
    assert "".join(_reverse_ltr_runs(list(")3002 ,oeY & drehpehS("))) == "(Shepherd & Yeo, 2003)"


def test_list_number_pieces_join():
    pieces = [Line("1", True, (535, 225, 541, 238), 12, True), Line(".", True, (528, 225, 535, 238), 12, True),
              Line("الإنشاء والاستلام", True, (75, 225, 528, 238), 12, False)]
    assert [ln.text for ln in _join_fragments(pieces)] == ["1. الإنشاء والاستلام"]


def test_border_boxes_are_not_columns():
    # Word's cell borders read as hair-thin columns: 54|59 … 135|141|146 … 535 is two columns.
    xs = [54, 59, 135, 141, 146, 535]
    table = SimpleNamespace(bbox=(54, 100, 541, 200), rows=[SimpleNamespace(cells=[(a, 100, b, 200) for a, b in zip(xs, xs[1:])])])
    cols, rows = _grid(table)
    assert len(cols) == 3 and len(rows) == 2
