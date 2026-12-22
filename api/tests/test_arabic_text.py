"""Arabic text and tables as different programs write them into PDFs."""
import re
from pathlib import Path
from types import SimpleNamespace

import docx
import pymupdf
import pytest

from app.tools.arabic_text import FATHATAN, Glyph, Style, _attach, _line, lines_on
from app.tools.base import ToolUserError
from app.tools.pdf_more import RedactOptions, _fold, redact
from app.tools.pdf_to_word import run as pdf_to_word
from app.tools.pdf_to_word import PdfToWordOptions, _grid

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
    with pymupdf.open(FIXTURES / f"{name}.pdf") as doc:
        assert [line.text for page in doc for line in lines_on(page)] == SENTENCES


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


@pytest.mark.parametrize("words", ["الالتزام\nكلمة ليست هنا", "زرافة"])
def test_redaction_refuses_when_a_word_is_missing(words, tmp_path):
    with pytest.raises(ToolUserError, match="someNotFound"):
        redact([FIXTURES / "chrome.pdf"], tmp_path, RedactOptions(words=words))


@pytest.mark.parametrize("name", ["chrome_dots", "chrome_reem", "libreoffice_dots"])
def test_fonts_that_draw_dots_apart(name):
    """Newer Noto fonts draw "ز" as a body and a dot, neither with a name: "جامعة" used to come out as "حامعه"."""
    with pymupdf.open(FIXTURES / f"{name}.pdf") as doc:
        text = " ".join(line.text for page in doc for line in lines_on(page))
    for sentence in [*SENTENCES, "تفتقر المنشأة إلى خطة قابلة للتنفيذ، ويقتضي ذلك تقييمًا شاملًا",
                     "جامعة الملك عبدالعزيز · كلية الآداب والعلوم الإنسانية"]:
        assert sentence in text


def test_report_keeps_its_parts(tmp_path):
    """Contents page, bullets, tinted box, diagram, caption, footer: each as Word's own."""
    [out] = pdf_to_word([FIXTURES / "report.pdf"], tmp_path, PdfToWordOptions())
    doc = docx.Document(out)
    texts = [p.text for p in doc.paragraphs]
    xml = doc.element.xml
    assert "مقدمة التقرير\t1" in texts
    assert [p.text for p in doc.paragraphs if p.style.name == "List Bullet"] == ["توحيد الإجراءات في مكتبة واحدة", "رقمنة سجلات الصيانة خلال ثلاثة أشهر"]
    assert re.search('w:fill="F[01]F[345]F[789]"', xml)
    assert len(doc.inline_shapes) == 1 and "البناء والترحيل" in xml.split("descr=")[1].split(">")[0]
    assert not any("البناء والترحيل" in t for t in texts)  # not spilled as loose lines too
    assert "الشكل 1: هيكل تقسيم العمل للمشروع" in texts
    assert "تقرير تجريبي · منصة إدارة المحتوى" in doc.sections[0].footer.paragraphs[0].text
    assert "PAGE" in doc.sections[0].footer._element.xml and not any("تقرير تجريبي" in t for t in texts)
    assert [[c.text for c in r.cells] for r in doc.tables[0].rows][1] == ["سرعة الإنجاز", "12.5%"]
    assert len(doc.tables) == 1


def test_merged_cells_keep_their_words(tmp_path):
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        for rect in [(72, 100, 270, 130), (270, 100, 480, 130), (72, 130, 270, 160), (270, 130, 480, 160), (72, 160, 480, 190)]:
            page.draw_rect(rect)
        for x, y, text in [(80, 120, "Tool"), (280, 120, "Use"), (80, 150, "Asana"), (280, 150, "Tasks"), (80, 180, "A note that runs across the whole width of the table")]:
            page.insert_text((x, y), text)
        pdf.save(tmp_path / "merged.pdf")
    [out] = pdf_to_word([tmp_path / "merged.pdf"], tmp_path, PdfToWordOptions())
    rows = [[c.text for c in r.cells] for r in docx.Document(out).tables[0].rows]
    assert rows == [["Tool", "Use"], ["Asana", "Tasks"], ["A note that runs across the whole width of the table"] * 2]


def test_double_spaced_paragraphs_and_quoted_latin(tmp_path):
    """Lines set far apart are one paragraph; a quoted Latin phrase and the words after it stay in one left-to-right run."""
    [out] = pdf_to_word([FIXTURES / "double_spaced.pdf"], tmp_path, PdfToWordOptions())
    doc = docx.Document(out)
    texts = [p.text for p in doc.paragraphs]
    assert "This guide helps students search databases and borrow electronic books. Office hours are 9:00 to 17:00, Sunday to Thursday." in texts
    assert any(t.startswith("أُعدّ هذا الدليل") and t.endswith("خارج الجامعة.") for t in texts)
    assert any('"information science" AND archives.' == r.text for p in doc.paragraphs for r in p.runs)
    assert 'w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"' in doc.settings.element.xml
