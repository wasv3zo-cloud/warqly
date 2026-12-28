"""PDF → JPG, PDF → Excel and Repair PDF: PyMuPDF / pikepdf only, no external program."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Literal

import pikepdf
import pymupdf
from openpyxl import Workbook
from pydantic import BaseModel

from .base import ServerTool, ToolUserError
from .arabic_text import lines_on

MAX_PAGES = 300


def _open(src: Path) -> pymupdf.Document:
    try:
        doc = pymupdf.open(src)
    except Exception as exc:
        raise ToolUserError("wrongType") from exc
    if doc.needs_pass:
        raise ToolUserError("encrypted")
    if doc.page_count > MAX_PAGES:
        raise ToolUserError("tooManyPages")
    return doc


# ------------------------------------------------------- PDF → JPG or PNG --

class JpgOptions(BaseModel):
    dpi: Literal[96, 150, 300] = 150
    format: Literal["jpg", "png"] = "jpg"


def to_jpg(inputs: list[Path], workdir: Path, opts: JpgOptions) -> list[Path]:
    src = inputs[0]
    outputs = []
    with _open(src) as doc:
        for page in doc:
            dest = workdir / f"{src.stem}_{page.number + 1}.{opts.format}"
            page.get_pixmap(dpi=opts.dpi).save(dest, jpg_quality=88)
            outputs.append(dest)
    return outputs  # several pages are zipped by processing._bundle


# ----------------------------------------------------------- PDF → Excel --

class ExcelOptions(BaseModel):
    pass


def _cell_text(page: pymupdf.Page, bbox) -> str:
    # Same glyph-order rebuild as PDF → Word, so Arabic cells read correctly.
    return " ".join(line.text for line in lines_on(page, clip=pymupdf.Rect(bbox))) if bbox else ""


NUMBER = re.compile(r"-?(?:0|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)(?:\.\d+)?")


def _number(text: str):
    """Numbers become real numbers so Excel can sum them; anything else stays text. So do phone and ID numbers:
    Excel would drop their first zero, and show a long one as 9.66E+11."""
    plain = text.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩٫٬", "0123456789.,")).strip()
    if not NUMBER.fullmatch(plain) or sum(c.isdigit() for c in plain.split(".")[0]) > (15 if "," in plain else 11):
        return text
    plain = plain.replace(",", "")
    return float(plain) if "." in plain else int(plain)


def _add_row(ws, values: list) -> None:
    ws.append(values)
    for cell in ws[ws.max_row]:
        if cell.data_type == "f":  # a PDF must not be able to plant a formula
            cell.data_type = "s"


def to_excel(inputs: list[Path], workdir: Path, _opts: ExcelOptions) -> list[Path]:
    src = inputs[0]
    wb = Workbook()
    wb.remove(wb.active)
    with _open(src) as doc:
        for page in doc:
            tables = page.find_tables().tables
            for n, table in enumerate(tables, 1):
                ws = wb.create_sheet(f"{page.number + 1}" + (f"-{n}" if len(tables) > 1 else ""))
                for row in table.rows:
                    _add_row(ws, [_number(_cell_text(page, cell)) for cell in row.cells])
                ws.sheet_view.rightToLeft = any(line.rtl for line in lines_on(page, clip=table.bbox))
            if not tables:  # no ruled table: one row per text line, so nothing is lost
                lines = lines_on(page)
                if lines:
                    ws = wb.create_sheet(str(page.number + 1))
                    for line in lines:
                        _add_row(ws, [line.text])
                    ws.sheet_view.rightToLeft = any(line.rtl for line in lines)
    if not wb.worksheets:
        raise ToolUserError("noText")
    dest = workdir / f"{src.stem}.xlsx"
    wb.save(dest)
    return [dest]


# ------------------------------------------------------------ Repair PDF --

class RepairOptions(BaseModel):
    pass


def repair(inputs: list[Path], workdir: Path, _opts: RepairOptions) -> list[Path]:
    src = inputs[0]
    dest = workdir / f"{src.stem}_repaired.pdf"
    try:
        with pikepdf.open(src) as pdf:  # qpdf rebuilds a broken xref table while reading
            pdf.save(dest)
        return [dest]
    except pikepdf.PasswordError as exc:
        raise ToolUserError("encrypted") from exc
    except pikepdf.PdfError:
        pass
    try:  # MuPDF recovers some files qpdf gives up on
        with pymupdf.open(src) as doc:
            doc.save(dest, garbage=3, deflate=True)
    except Exception as exc:
        raise ToolUserError("convertFailed") from exc
    return [dest]


pdf_to_jpg_tool = ServerTool(
    slug="pdf-to-jpg", extensions=(".pdf",), max_files=1, max_mb=100,
    options=JpgOptions, run=to_jpg, is_available=lambda: True,  # type: ignore[arg-type]
)
pdf_to_excel_tool = ServerTool(
    slug="pdf-to-excel", extensions=(".pdf",), max_files=1, max_mb=50,
    options=ExcelOptions, run=to_excel, is_available=lambda: True,  # type: ignore[arg-type]
)
repair_tool = ServerTool(
    slug="repair-pdf", extensions=(".pdf",), max_files=1, max_mb=100,
    options=RepairOptions, run=repair, is_available=lambda: True,  # type: ignore[arg-type]
)
