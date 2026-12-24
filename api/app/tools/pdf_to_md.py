"""PDF → Markdown (.md): the Word converter already finds headings, lists, tables and Arabic; this writes them as text."""
from __future__ import annotations

import re
from pathlib import Path

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

from .base import ServerTool, ToolUserError
from .pdf_to_word import PdfToWordOptions
from .pdf_to_word import run as to_word

PREFIX = {"Heading 1": "# ", "Heading 2": "## ", "List Bullet": "- "}
SPECIAL = re.compile(r"([\\`*_\[\]<>|])")
STARTS_BLOCK = re.compile(r"^(#{1,6}\s|[-+]\s|>|\s*(?:-{3,}|={3,})\s*$)")  # plain text Markdown would read as a heading, list or rule


def _inline(p: Paragraph, *, plain: bool = False) -> str:
    """The paragraph's words with **bold** and *italic*, marks kept tight against the text."""
    pieces: list[list] = []
    for run in p.runs:
        style = (bool(run.bold), bool(run.italic)) if not plain else (False, False)
        if pieces and (pieces[-1][0] == style or not run.text.strip()):
            pieces[-1][1] += run.text
        else:
            pieces.append([style, run.text])
    out = ""
    for (bold, italic), text in pieces:
        mark = "**" * bold + "*" * italic
        body = SPECIAL.sub(r"\\\1", text.strip())
        lead, tail = text[:len(text) - len(text.lstrip())], text[len(text.rstrip()):]
        out += f"{lead}{mark}{body}{mark[::-1]}{tail}" if body else text
    return re.sub(r"[^\S\n]+", " ", out.replace("\t", " … ")).strip()


def _is_code(p: Paragraph) -> bool:
    return bool(p.text.strip()) and all(r.font.name == "Courier New" for r in p.runs if r.text.strip())


def _table(table: Table) -> str:
    rows = []
    for row in table.rows:
        seen, cells = set(), []
        for cell in row.cells:  # a merged cell comes once per column; its text belongs in the first
            text = "" if cell._tc in seen else "<br>".join(filter(None, (_inline(p, plain=True) for p in cell.paragraphs)))
            seen.add(cell._tc)
            cells.append(text.replace("\n", "<br>"))
        rows.append("| " + " | ".join(cells) + " |")
    return "\n".join([rows[0], "|" + " --- |" * len(table.columns), *rows[1:]])


def _blocks(parent) -> list[str]:
    out: list[str] = []
    code: list[str] = []

    def end_code() -> None:
        if code:
            out.append("```\n" + "\n".join(code) + "\n```")
            code.clear()

    for item in parent.iter_inner_content():
        if isinstance(item, Paragraph) and _is_code(item):
            code.append(item.text)
            continue
        end_code()
        if isinstance(item, Table):
            if item.style is not None and item.style.name == "Table Grid":
                out.append(_table(item))
            else:  # columns the Word file uses to set pictures beside text
                for cell in item.rows[0].cells:
                    out += _blocks(cell)
            continue
        prefix = PREFIX.get(item.style.name, "")
        text = _inline(item, plain=prefix.startswith("#"))
        if not text:
            continue
        if not prefix:
            text = STARTS_BLOCK.sub(lambda m: "\\" + m[0], text)
        if prefix == "- " and out and out[-1].startswith("- "):
            out[-1] += f"\n- {text}"  # one list, not a list per item
        else:
            out.append(prefix + text)
    end_code()
    return out


def run(inputs: list[Path], workdir: Path, opts: PdfToWordOptions) -> list[Path]:
    [word] = to_word(inputs, workdir, opts)
    blocks = _blocks(Document(word))
    if not blocks:
        raise ToolUserError("noText")
    dest = workdir / f"{inputs[0].stem}.md"
    dest.write_text("\n\n".join(blocks) + "\n", encoding="utf-8", newline="\n")
    return [dest]


tool = ServerTool(
    slug="pdf-to-markdown",
    extensions=(".pdf",),
    max_files=1,
    max_mb=50,
    options=PdfToWordOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: True,
)
