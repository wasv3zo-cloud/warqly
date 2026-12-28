"""Checks what is inside the files e2e/tools.cjs produced."""
import sys
import zipfile
from pathlib import Path

import docx
import openpyxl
import pikepdf
import pptx
import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
from app.tools.arabic_text import lines_on  # reads Arabic in the right order

OUT, IN = Path(__file__).parent / "out", Path(__file__).parent / "files"


def pdf(slug, **kw):
    return pymupdf.open(OUT / f"{slug}.pdf", **kw)


def text(doc):
    return "\n".join(ln.text for page in doc for ln in lines_on(page))


def differs(doc, page, source):
    return doc[page].get_pixmap(dpi=50).samples != pymupdf.open(IN / source)[page].get_pixmap(dpi=50).samples


def numbered(page):
    """Ink in the middle of the bottom edge, as the reader sees the page."""
    r = page.rect
    dots = page.get_pixmap(clip=pymupdf.Rect(r.width / 2 - 30, r.height - 45, r.width / 2 + 30, r.height - 15), dpi=100).samples
    return min(dots) < 120


def unlocks(password):
    try:
        with pikepdf.open(OUT / "protect-pdf.pdf", password=password):
            return True
    except pikepdf.PasswordError:
        return False


def upright(page):
    """A phone photo of a page that is dark along its top and left, and nowhere else."""
    pix = page.get_pixmap(dpi=72)
    box = pymupdf.Rect(page.get_image_info()[0]["bbox"])
    dark = lambda x, y: pix.pixel(int(box.x0 + box.width * x), int(box.y0 + box.height * y))[0] < 90
    return box.height > box.width and dark(.9, .1) and dark(.1, .9) and not dark(.9, .9)


sheet = openpyxl.load_workbook(OUT / "pdf-to-excel.xlsx").active
values = [c for row in sheet.iter_rows(values_only=True) for c in row]
word = docx.Document(OUT / "pdf-to-word.docx")
redacted = text(pdf("redact-pdf"))
markdown = (OUT / "pdf-to-markdown.md").read_text(encoding="utf-8")
flow = pdf("workflow")
CHECKS = {
    "merge-pdf": pdf("merge-pdf").page_count == 2,
    "split-pdf": len(zipfile.ZipFile(OUT / "split-pdf.zip").namelist()) == 2,
    "remove-pages": pdf("remove-pages").page_count == 4 and "الصفحة 2" not in text(pdf("remove-pages")),
    "extract-pages": pdf("extract-pages").page_count == 3,
    "rotate-pdf": pdf("rotate-pdf")[0].rotation == 90,
    "jpg-to-pdf": pdf("jpg-to-pdf").page_count == 6 and all(upright(pdf("jpg-to-pdf")[n]) for n in (2, 3, 4, 5)),
    "slides-handout": pdf("slides-handout").page_count == -(-pymupdf.open(IN / "01.pdf").page_count // 4) and pdf("slides-handout")[0].rect.width < 600,
    "page-numbers": all(numbered(p) for p in pdf("page-numbers")),  # on a cropped page and on a turned one
    "watermark": differs(pdf("watermark"), 0, "04.pdf"),
    "compress-pdf": (OUT / "compress-pdf.pdf").stat().st_size < (IN / "photo.pdf").stat().st_size / 2,
    "office-to-pdf": "مرحبا بالعالم" in text(pdf("office-to-pdf")),
    "protect-pdf": unlocks("1234") and not unlocks(""),
    "unlock-pdf": not pdf("unlock-pdf").needs_pass,
    "ocr-pdf": len(pdf("ocr-pdf")[0].get_text().strip()) > 50,
    "pdf-to-word": len(word.tables) == 1 and len(word.tables[0].columns) == 4 and "تقرير المبيعات" in [p.text for p in word.paragraphs],
    "pdf-to-jpg": len(zipfile.ZipFile(OUT / "pdf-to-jpg.zip").namelist()) == 5,
    "pdf-to-excel": 380 in values and "المنتج" in values,
    "repair-pdf": pdf("repair-pdf").page_count == 5 and not pdf("repair-pdf").is_repaired,
    "organize-pdf": pdf("organize-pdf").page_count == 319,  # every page but the one taken out
    "two files of one name": len(set(zipfile.ZipFile(OUT / "rotate-pdf.zip").namelist())) == 2,
    "sign-pdf": len(pdf("sign-pdf")[0].get_images()) == 1,
    "edit-pdf": differs(pdf("edit-pdf"), 0, "04.pdf"),
    "crop-pdf": pdf("crop-pdf")[0].rect.width < pymupdf.open(IN / "04.pdf")[0].rect.width,
    "fill-form": differs(pdf("fill-form"), 0, "06.pdf") and any(w.field_value == "تركي" for w in pdf("fill-form")[0].widgets()),
    "redact-pdf": "@" not in redacted and len(redacted) > 20,
    "compare-pdf": pdf("compare-pdf")[0].rect.width > 1000,
    "pdf-to-pptx": len(pptx.Presentation(OUT / "pdf-to-pptx.pptx").slides) == 5,
    "pdf-to-pdfa": "pdfaid" in pdf("pdf-to-pdfa").get_xml_metadata(),
    "html-to-pdf": len(text(pdf("html-to-pdf"))) > 50,
    "pdf-to-markdown": "| 380 |" in markdown and "## تقرير المبيعات" in markdown,
    "create-form": [(w.field_name, w.field_type_string, w.choice_values) for w in pdf("create-form")[0].widgets()] == [
        ("الاسم الكامل", "Text", None), ("مربع اختيار 2", "CheckBox", None), ("قائمة 3", "ComboBox", [("نعم", "نعم"), ("لا", "لا")])],
    "workflow": flow.needs_pass and flow.authenticate("1234") and flow.page_count == 3 and "مرحبا بالعالم" in text(flow),
}
bad = [slug for slug, ok in CHECKS.items() if not ok]
print(f"{len(CHECKS) - len(bad)} of {len(CHECKS)} correct", "— wrong: " + ", ".join(bad) if bad else "")
sys.exit(bool(bad))
