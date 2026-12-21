"""Arabic text and tables as different programs write them into PDFs."""
from pathlib import Path
from types import SimpleNamespace

import pymupdf
import pytest

from app.tools.arabic_text import FATHATAN, Glyph, Style, _attach, _line, lines_on
from app.tools.base import ToolUserError
from app.tools.pdf_more import RedactOptions, _fold, redact
from app.tools.pdf_to_word import _grid

FIXTURES = Path(__file__).parent / "fixtures"
SENTENCES = [
    "الإدارة العامة للأرشيف والوثائق الإلكترونية في الجامعة",
    "أولًا: الأهداف الأساسية للمشروع الأول",
    "تُسجَّل المعاملات وتُصنَّف فور وصولها إلى النظام",
    "قال الأستاذ: لا بأس بالاستعانة بالآلات الحديثة لأداء الأعمال",
    "بلغت النسبة 12.5% في عام 2026 مقابل 9.8% في عام 2025",
    "يستخدم الفريق نظام ISO 15489 وبرنامج Excel لإعداد التقارير",
    "مثلًا، يُعدّ الالتزام بالمواعيد شرطًا أساسيًا للنجاح",
    "راجع (Shepherd & Yeo, 2003) والملاحق الإضافية",
    "البريد: info@example.com والهاتف 0551234567",
    "هؤلاء الطلاب الأوائل ملأوا الاستمارة كاملةً",
    "إنّ الله على كل شيء قدير",
    "السؤال الثالث: ما الفرق بين الحفظ والإتلاف؟",
]


@pytest.mark.parametrize("name", ["chrome", "chrome_kufi", "libreoffice"])
def test_sentences_read_exactly(name):
    expected = list(SENTENCES)
    if name == "libreoffice":  # it draws this tanween without saying which vowel it is
        expected[9] = expected[9].replace("كاملةً", "كاملة")
    with pymupdf.open(FIXTURES / f"{name}.pdf") as doc:
        assert [line.text for page in doc for line in lines_on(page)] == expected


def word(*letters):
    """A word as Word draws it, left to right: (text, x0, x1)."""
    glyphs = [Glyph(t, x0, x1, 0, 12, 10, Style()) for t, x0, x1 in letters]
    return _line(_attach(glyphs, []), arabic_page=True).text


def test_word_names_a_lam_alef_lam_fathatan():
    assert word(("ل" + FATHATAN, 483.4, 489.3), ("ا", 489.3, 491.9), ("و", 491.8, 497.3)) == "والا"


def test_word_names_a_fathatan_alef():
    assert word(("ا", 524.9, 528), ("ا", 527.9, 527.9), ("ي", 527.9, 531.4), ("ن", 531.5, 535)) == "نيًا"
    assert word(("ا", 208.9, 208.9), ("لا", 205.1, 212.3), ("ب", 212.3, 215.3)) == "بلًا"


def test_citation_with_brackets_named_by_shape():
    letters = [(c, 10 + 5 * i, 15 + 5 * i) for i, c in enumerate("(Shepherd & Yeo, 2003)")]
    arabic = [(c, 125 + 5 * i, 130 + 5 * i) for i, c in enumerate(reversed("النهائي"))]
    assert word(*letters, *arabic) == "النهائي (Shepherd & Yeo, 2003)"
    assert word((")", 0, 4), ("م", 4, 9), ("و", 9, 14), ("ي", 14, 19), ("(", 19, 23)) == "(يوم)"
    assert word(("(", 0, 4), ("م", 4, 9), ("و", 9, 14), ("ي", 14, 19), (")", 19, 23)) == "(يوم)"


def test_border_boxes_are_not_columns():
    # Word's cell borders read as hair-thin columns: 54|59 … 135|141|146 … 535 is two columns.
    xs = [54, 59, 135, 141, 146, 535]
    table = SimpleNamespace(bbox=(54, 100, 541, 200), rows=[SimpleNamespace(cells=[(a, 100, b, 200) for a, b in zip(xs, xs[1:])])])
    cols, rows = _grid(table, x_centers=[100, 300], y_centers=[150])
    assert len(cols) == 3 and len(rows) == 2


def test_narrow_rows_with_text_stay_separate():
    # Rows 13 points high are real rows when text sits in each.
    ys = [100, 113, 126, 139]
    table = SimpleNamespace(bbox=(0, 100, 200, 139), rows=[SimpleNamespace(cells=[(0, a, 200, b)]) for a, b in zip(ys, ys[1:])])
    assert _grid(table, x_centers=[100], y_centers=[106, 119, 132])[1] == ys


@pytest.mark.parametrize("name", ["chrome", "chrome_kufi", "libreoffice"])
@pytest.mark.parametrize("phrase", ["الأهداف الأساسية", "الإلكترونية", "الالتزام", "تسجل", "Yeo, 2003", "info@example.com", "بالالات الحديثه"])
def test_redaction_removes_the_words(name, phrase, tmp_path):
    [out] = redact([FIXTURES / f"{name}.pdf"], tmp_path, RedactOptions(words=phrase))
    with pymupdf.open(out) as doc:
        assert _fold(phrase) not in _fold(" ".join(line.text for page in doc for line in lines_on(page)))


def test_redaction_refuses_when_a_word_is_missing(tmp_path):
    with pytest.raises(ToolUserError, match="someNotFound"):
        redact([FIXTURES / "chrome.pdf"], tmp_path, RedactOptions(words="الالتزام\nكلمة ليست هنا"))
