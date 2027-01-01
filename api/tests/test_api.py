"""API tests: run every server tool through the real HTTP flow."""
import dataclasses
import io
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from datetime import timedelta

import httpx
import pikepdf
import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.cleanup import delete_expired
from app.db import SessionLocal, Task, utcnow
from app.main import app
from app.tools import TOOLS


def make_pdf(pages: int = 2, password: str | None = None) -> bytes:
    pdf = pikepdf.new()
    for _ in range(pages):
        pdf.add_blank_page(page_size=(595, 842))
    buf = io.BytesIO()
    kwargs = {"encryption": pikepdf.Encryption(user=password, owner=password)} if password else {}
    pdf.save(buf, **kwargs)
    return buf.getvalue()


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def run(client, tool, files, options=None, expect="done"):
    task = client.post("/tasks", json={"tool": tool}).json()
    r = client.post(f"/tasks/{task['id']}/files", files=[("files", f) for f in files])
    assert r.status_code == 200, r.text
    r = client.post(f"/tasks/{task['id']}/process", json=options or {})
    assert r.status_code == 202, r.text
    for _ in range(200):
        state = client.get(f"/tasks/{task['id']}").json()
        if state["status"] in ("done", "failed"):
            break
        time.sleep(0.1)
    assert state["status"] == expect, state
    return task["id"], state


def test_health_lists_tools(client):
    tools = client.get("/health").json()["tools"]
    assert set(tools) == {"compress-pdf", "office-to-pdf", "protect-pdf", "unlock-pdf", "ocr-pdf", "pdf-to-word",
                          "pdf-to-jpg", "pdf-to-excel", "repair-pdf",
                          "redact-pdf", "compare-pdf", "pdf-to-pptx", "pdf-to-pdfa", "html-to-pdf", "merge-pdf",
                          "pdf-to-markdown", "jpg-to-pdf", "slides-handout", "remove-pages", "extract-pages", "organize-pdf"}


@pytest.mark.skipif(not TOOLS["compress-pdf"].is_available(), reason="Ghostscript not installed")
def test_compress_and_download(client):
    tid, state = run(client, "compress-pdf", [("تقرير.pdf", make_pdf(3), "application/pdf")], {"level": "extreme"})
    assert state["output_name"] == "تقرير_compressed.pdf"
    r = client.get(f"/tasks/{tid}/download")
    assert r.content.startswith(b"%PDF")
    assert "filename*=UTF-8''" in r.headers["content-disposition"]


@pytest.mark.skipif(not TOOLS["compress-pdf"].is_available(), reason="Ghostscript not installed")
def test_two_files_come_back_as_zip(client):
    files = [("a.pdf", make_pdf(), "application/pdf"), ("b.pdf", make_pdf(), "application/pdf")]
    _, state = run(client, "compress-pdf", files)
    assert state["output_name"].endswith(".zip")


@pytest.mark.skipif(not TOOLS["compress-pdf"].is_available(), reason="Ghostscript not installed")
def test_compress_to_target_size(client):
    tid, state = run(client, "compress-pdf", [("واجب.pdf", make_pdf(3), "application/pdf")], {"targetMb": 1})
    assert state["output_name"] == "واجب_compressed.pdf"
    assert len(client.get(f"/tasks/{tid}/download").content) <= 1024 * 1024


def test_target_size_takes_the_sharpest_step_that_fits(tmp_path, monkeypatch):
    """Ghostscript is replaced by fixed sizes, one for each step."""
    from app.tools import compress

    steps = compress.TARGET_STEPS
    size = {step: 900 - 50 * i for i, step in enumerate(steps)}
    calls = []

    def fake(_gs, _src, dest, *step):
        calls.append(step)
        dest.write_bytes(b"x" * size[step])

    monkeypatch.setattr(compress, "_step", fake)
    src, dest = tmp_path / "in.pdf", tmp_path / "out.pdf"
    src.write_bytes(b"x" * 1000)
    for limit in range(150, 1000, 10):
        calls.clear()
        compress._to_target("gs", src, dest, limit, tmp_path)
        fits = [s for s in size.values() if s <= limit]
        # A limit no step reaches hands back the smallest file made, never the original.
        assert dest.stat().st_size == (max(fits) if fits else min(size.values())), limit
        assert len(calls) <= 4

    # A file already under the limit is copied untouched.
    calls.clear()
    compress._to_target("gs", src, dest, 5000, tmp_path)
    assert dest.read_bytes() == src.read_bytes() and not calls


@pytest.mark.skipif(not TOOLS["compress-pdf"].is_available(), reason="Ghostscript not installed")
def test_a_size_limit_is_used_and_not_wasted(tmp_path):
    """Photos of 6 MB under a 3 MB limit used to come back as 0.4 MB."""
    import random

    import pymupdf
    from PIL import Image

    from app.tools import compress

    doc = pymupdf.open()
    for n in range(2):
        noise = Image.frombytes("RGB", (375, 500), random.Random(n).randbytes(375 * 500 * 3))
        noise.resize((3000, 4000), Image.BICUBIC).save(tmp_path / "p.jpg", quality=95)
        doc.new_page().insert_image(pymupdf.Rect(20, 20, 575, 760), filename=tmp_path / "p.jpg")
    src, dest = tmp_path / "in.pdf", tmp_path / "out.pdf"
    doc.save(src)
    limit = src.stat().st_size // 2
    compress._to_target(compress.ghostscript(), src, dest, limit, tmp_path)
    assert limit * 0.6 < dest.stat().st_size <= limit


@pytest.mark.skipif(not TOOLS["office-to-pdf"].is_available(), reason="LibreOffice not installed")
def test_office_to_pdf(client):
    rtf = rb"{\rtf1\ansi Hello Warqly\par}"
    tid, state = run(client, "office-to-pdf", [("doc.rtf", rtf, "application/rtf")])
    assert state["output_name"] == "doc.pdf"
    assert client.get(f"/tasks/{tid}/download").content.startswith(b"%PDF")


def test_protect_then_unlock(client):
    tid, _ = run(client, "protect-pdf", [("x.pdf", make_pdf(), "application/pdf")], {"password": "s3cret"})
    locked = client.get(f"/tasks/{tid}/download").content
    with pytest.raises(pikepdf.PasswordError):
        pikepdf.open(io.BytesIO(locked))

    _, state = run(client, "unlock-pdf", [("x.pdf", locked, "application/pdf")], {"password": "nope"}, expect="failed")
    assert state["error"] == "wrongPassword"

    tid, _ = run(client, "unlock-pdf", [("x.pdf", locked, "application/pdf")], {"password": "s3cret"})
    assert len(pikepdf.open(io.BytesIO(client.get(f"/tasks/{tid}/download").content)).pages) == 2


def test_rejects_fake_pdf_and_wrong_extension(client):
    task = client.post("/tasks", json={"tool": "protect-pdf"}).json()
    r = client.post(f"/tasks/{task['id']}/files", files=[("files", ("x.pdf", b"not a pdf", "application/pdf"))])
    assert r.status_code == 400 and r.json()["detail"] == "wrongType"
    r = client.post(f"/tasks/{task['id']}/files", files=[("files", ("x.exe", make_pdf(), "application/pdf"))])
    assert r.status_code == 400


def test_short_password_is_rejected(client):
    task = client.post("/tasks", json={"tool": "protect-pdf"}).json()
    client.post(f"/tasks/{task['id']}/files", files=[("files", ("x.pdf", make_pdf(), "application/pdf"))])
    assert client.post(f"/tasks/{task['id']}/process", json={"password": "12"}).status_code == 422


def test_delete_and_expiry(client):
    tid, _ = run(client, "protect-pdf", [("x.pdf", make_pdf(), "application/pdf")], {"password": "abcd"})
    assert client.delete(f"/tasks/{tid}").status_code == 204
    assert client.get(f"/tasks/{tid}").status_code == 404

    tid, _ = run(client, "protect-pdf", [("x.pdf", make_pdf(), "application/pdf")], {"password": "abcd"})
    with SessionLocal() as db:
        db.get(Task, tid).expires_at = utcnow() - timedelta(minutes=1)
        db.commit()
    assert delete_expired() >= 1
    assert client.get(f"/tasks/{tid}").status_code == 404


# ------------------------------------------------------------ phase 3: Arabic --

from pathlib import Path

import docx

FIXTURES = Path(__file__).parent / "fixtures"


def docx_text(data: bytes) -> str:
    return "\n".join(p.text for p in docx.Document(io.BytesIO(data)).paragraphs)


def test_pdf_to_word_keeps_arabic_order_and_rtl(client):
    pdf = (FIXTURES / "arabic_text.pdf").read_bytes()
    tid, state = run(client, "pdf-to-word", [("مستند.pdf", pdf, "application/pdf")], {"ocr": "off"})
    assert state["output_name"] == "مستند.docx"
    data = client.get(f"/tasks/{tid}/download").content
    text = docx_text(data)
    assert "الإلكترونية" in text            # lam-alef ligature rebuilt correctly
    assert "عام 2030" in text and "85%" in docx.Document(io.BytesIO(data)).tables[0].cell(1, 1).text
    first = docx.Document(io.BytesIO(data)).paragraphs[0]
    assert first._p.pPr.find("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}bidi") is not None


@pytest.mark.skipif(not TOOLS["ocr-pdf"].is_available(), reason="Tesseract not installed")
def test_ocr_makes_scanned_pdf_searchable(client):
    scan = (FIXTURES / "arabic_scan.pdf").read_bytes()
    tid, _ = run(client, "ocr-pdf", [("scan.pdf", scan, "application/pdf")], {"lang": "ara+eng"})
    import pymupdf
    page = pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content)[0]
    assert len(page.get_text().strip()) > 30   # a text layer now exists


@pytest.mark.skipif(not TOOLS["ocr-pdf"].is_available(), reason="Tesseract not installed")
def test_pdf_to_word_ocrs_scanned_pages(client):
    scan = (FIXTURES / "arabic_scan.pdf").read_bytes()
    tid, _ = run(client, "pdf-to-word", [("scan.pdf", scan, "application/pdf")], {"ocr": "auto", "lang": "ara"})
    assert "الحوكمة" in docx_text(client.get(f"/tasks/{tid}/download").content)


def test_pdf_to_jpg_zips_pages(client):
    _, state = run(client, "pdf-to-jpg", [("two.pdf", make_pdf(2), "application/pdf")], {"dpi": 96})
    assert state["output_name"].endswith(".zip")


def test_pdf_to_png(client):
    tid, state = run(client, "pdf-to-jpg", [("one.pdf", make_pdf(1), "application/pdf")], {"dpi": 96, "format": "png"})
    assert state["output_name"].endswith(".png")
    got = client.get(f"/tasks/{tid}/download")
    assert got.content.startswith(b"\x89PNG") and got.headers["content-type"] == "image/png"


def test_pdf_to_markdown(client):
    report = (FIXTURES / "report.pdf").read_bytes()
    tid, state = run(client, "pdf-to-markdown", [("تقرير.pdf", report, "application/pdf")])
    assert state["output_name"] == "تقرير.md"
    text = client.get(f"/tasks/{tid}/download").content.decode()
    assert "# نتائج القياس\n" in text
    assert "- توحيد الإجراءات في مكتبة واحدة\n- رقمنة سجلات الصيانة خلال ثلاثة أشهر\n" in text
    assert "| المؤشر | القيمة |\n| --- | --- |\n| سرعة الإنجاز | 12.5% |" in text
    _, state = run(client, "pdf-to-markdown", [("blank.pdf", make_pdf(1), "application/pdf")], {"ocr": "off"}, expect="failed")
    assert state["error"] == "noText"


def test_markdown_escapes_plain_text():
    from docx import Document

    from app.tools.pdf_to_md import _blocks
    doc = Document()
    doc.add_paragraph("# ليس عنوانًا")
    p = doc.add_paragraph("سعر ")
    p.add_run("مهم ").bold = True
    p.add_run("5*3 <b>")
    table = doc.add_table(2, 2, style="Table Grid")
    table.cell(0, 0).merge(table.cell(0, 1)).text = "أ|ب"
    table.cell(1, 1).text = "ج"
    assert _blocks(doc) == ["\\# ليس عنوانًا", "سعر **مهم** 5\\*3 \\<b\\>", "| أ\\|ب |  |\n| --- | --- |\n|  | ج |"]


def test_compare_two_pdfs(client):
    _, state = run(client, "compare-pdf", [("a.pdf", make_pdf(1), "application/pdf"), ("b.pdf", make_pdf(2), "application/pdf")])
    assert state["output_name"].endswith("_compare.pdf")


def test_merge_on_engine(client):
    _, state = run(client, "merge-pdf", [("a.pdf", make_pdf(1), "application/pdf"), ("b.pdf", make_pdf(2), "application/pdf")])
    assert state["output_name"] == "merged.pdf"


def test_cancelled_task_leaves_nothing(client, monkeypatch):
    """Deleting a task while its tool runs drops the result instead of storing it."""
    from app.storage import get_storage
    tool = TOOLS["repair-pdf"] if "repair-pdf" in TOOLS else TOOLS["pdf-to-word"]
    started, saved = threading.Event(), []

    def slow(_inputs, workdir, _opts):
        started.set()
        time.sleep(0.5)
        (workdir / "x.pdf").write_bytes(b"%PDF-")
        return [workdir / "x.pdf"]

    monkeypatch.setitem(TOOLS, tool.slug, dataclasses.replace(tool, run=slow))
    monkeypatch.setattr(type(get_storage()), "upload_from", lambda _s, key, _p: saved.append(key))
    task = client.post("/tasks", json={"tool": tool.slug}).json()
    client.post(f"/tasks/{task['id']}/files", files=[("files", ("a.pdf", make_pdf(), "application/pdf"))])
    client.post(f"/tasks/{task['id']}/process", json={})
    assert started.wait(5)
    assert client.delete(f"/tasks/{task['id']}").status_code == 204
    time.sleep(1)
    assert saved == []


def test_locked_office_file_says_so(client):
    _, state = run(client, "office-to-pdf", [("a.docx", b"\xd0\xcf\x11\xe0" + b"x" * 600, "application/msword")], expect="failed")
    assert state["error"] == "encrypted"


# ------------------------------------------------------------ nothing private left behind --

def everything_in(data: bytes) -> str:
    """All the text a PDF holds anywhere: page text, every string of every object, every stream."""
    import pymupdf

    out = [data.decode("latin1")]
    with pymupdf.open(stream=data) as doc:
        out += [page.get_text() for page in doc]

    def walk(obj, depth=0):
        if isinstance(obj, pikepdf.String):
            out.append(str(obj))
        elif depth < 40 and isinstance(obj, pikepdf.Array):
            for item in obj:
                walk(item, depth + 1) if not getattr(item, "is_indirect", False) else None
        elif depth < 40 and isinstance(obj, (pikepdf.Dictionary, pikepdf.Stream)):
            for item in obj.values() if isinstance(obj, pikepdf.Dictionary) else obj.stream_dict.values():
                walk(item, depth + 1) if not getattr(item, "is_indirect", False) else None

    with pikepdf.open(io.BytesIO(data)) as pdf:
        for obj in pdf.objects:
            walk(obj)
            if isinstance(obj, pikepdf.Stream):
                raw = obj.read_bytes(decode_level=pikepdf.StreamDecodeLevel.generalized)
                out += [raw.decode("latin1"), raw.decode("utf-16-be", "ignore")]
    return "\n".join(out)


def test_redaction_reaches_what_no_page_shows(client):
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Contract with SecretName, 1000 riyals")
    page.insert_text((72, 90), "SecretName signs here", render_mode=3)  # invisible, as in scanned pages
    page.add_text_annot((300, 72), "ask SecretName first")
    page.add_freetext_annot((72, 200, 300, 230), "note: SecretName")
    field = pymupdf.Widget()
    field.field_name, field.field_type, field.rect = "who", pymupdf.PDF_WIDGET_TYPE_TEXT, pymupdf.Rect(72, 250, 300, 270)
    field.field_value = "SecretName"
    page.add_widget(field)
    for y, uri in ((300, "mailto:SecretName@example.com"), (330, "https://example.com/keep")):
        page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(72, y, 200, y + 15), "uri": uri})
    doc.new_page().insert_text((72, 72), "second page")
    doc.set_toc([[1, "About SecretName", 1], [2, "Terms", 2]])
    doc.set_metadata({"title": "SecretName contract", "author": "SecretName", "keywords": "x"})
    doc.set_xml_metadata("<x>SecretName</x>")
    doc.embfile_add("SecretName.txt", b"SecretName inside")
    tree = doc.get_new_xref()
    doc.update_object(tree, "<</Type/StructTreeRoot/K<</S/Figure/Alt(photo of SecretName)>>>>")
    doc.xref_set_key(doc.pdf_catalog(), "StructTreeRoot", f"{tree} 0 R")
    data = doc.tobytes()
    assert everything_in(data).count("SecretName") > 8

    tid, _ = run(client, "redact-pdf", [("a.pdf", data, "application/pdf")], {"words": "secretname"})
    result = client.get(f"/tasks/{tid}/download").content
    left = everything_in(result)
    assert "secretname" not in left.lower()
    assert "1000 riyals" in left and "second page" in left
    with pymupdf.open(stream=result) as out:
        assert [t for _, t, _ in out.get_toc()] == ["█████", "Terms"]
        assert [l["uri"] for l in out[0].get_links()] == ["https://example.com/keep"]


def test_passwords_are_never_written_down(client):
    from app.config import settings

    tid, _ = run(client, "protect-pdf", [("a.pdf", make_pdf(), "application/pdf")], {"password": "Find-me-7731"})
    with pikepdf.open(io.BytesIO(client.get(f"/tasks/{tid}/download").content), password="Find-me-7731"):
        pass
    for f in settings.data_dir.rglob("*"):
        assert f.is_dir() or b"Find-me-7731" not in f.read_bytes(), f


def test_excel_gets_no_formulas_from_a_pdf(client):
    import openpyxl
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "=cmd|'/c calc'!A1")
    page.insert_text((72, 100), "plain")
    table = doc.new_page()  # a ruled table takes the other way through the tool
    for x in (72, 272, 472):
        table.draw_line((x, 72), (x, 132))
    for y in (72, 102, 132):
        table.draw_line((72, y), (472, y))
    for x, y, text in ((80, 92, "=1+1"), (280, 92, "b"), (80, 122, "12"), (280, 122, "=A1")):
        table.insert_text((x, y), text)
    tid, _ = run(client, "pdf-to-excel", [("a.pdf", doc.tobytes(), "application/pdf")])
    book = openpyxl.load_workbook(io.BytesIO(client.get(f"/tasks/{tid}/download").content))
    cells = {c.value: c.data_type for ws in book for row in ws for c in row}
    assert cells == {"=cmd|'/c calc'!A1": "s", "plain": "s", "=1+1": "s", "b": "s", 12: "n", "=A1": "s"}


# ------------------------------------------------- files, helpers and Windows --

@pytest.mark.parametrize("name", ["خصم 50%.pdf", "تقرير %d نهائي.pdf", "100%s.pdf", "a%05d.pdf"])
@pytest.mark.parametrize("tool", ["compress-pdf", "pdf-to-pdfa"])
def test_percent_sign_in_a_name(client, tool, name):
    tid, state = run(client, tool, [(name, make_pdf(2), "application/pdf")])
    assert state["output_name"].startswith(name.removesuffix(".pdf"))
    with pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content) as out:
        assert out.page_count == 2


BAD_PDFS = {"encrypted": lambda: make_pdf(2, password="1234"), "wrongType": lambda: b"%PDF-1.7\nnothing here"}
OPTIONS = {"protect-pdf": {"password": "1234"}, "unlock-pdf": {"password": "0000"}, "redact-pdf": {"words": "x"},
           "remove-pages": {"pages": "1"}, "extract-pages": {"pages": "1"}, "organize-pdf": {"pages": [{"index": 0}]}}


@pytest.mark.parametrize("why", BAD_PDFS)
@pytest.mark.parametrize("tool", [s for s, t in TOOLS.items() if ".pdf" in t.extensions])
def test_a_locked_or_broken_pdf_is_never_a_success(client, tool, why):
    """Ghostscript once turned both into an empty PDF and the app said it was ready."""
    files = [("a.pdf", BAD_PDFS[why](), "application/pdf")] * (2 if tool in ("compare-pdf", "merge-pdf") else 1)
    _, state = run(client, tool, files, OPTIONS.get(tool), expect="failed")
    assert state["error"] != "unknown"
    if tool in ("compress-pdf", "pdf-to-pdfa"):
        assert state["error"] == why


def test_many_files_compress_together(client):
    _, state = run(client, "compress-pdf", [(f"{i}.pdf", make_pdf(), "application/pdf") for i in range(5)])
    assert state["output_name"].endswith(".zip")


def test_a_held_file_is_deleted_once_let_go(client, monkeypatch):
    """Windows refuses to delete an open file: the copy must go at the next look, not be forgotten."""
    from app import cleanup, storage
    from app.config import settings

    tid, _ = run(client, "protect-pdf", [("x.pdf", make_pdf(), "application/pdf")], {"password": "abcd"})
    folder = settings.data_dir / "files" / tid
    work = Path(tempfile.gettempdir()) / f"warqly-job-{tid[:8]}-abc"
    work.mkdir()
    other = Path(tempfile.gettempdir()) / "warqly-not-ours"
    other.mkdir(exist_ok=True)
    with monkeypatch.context() as held:
        held.setattr(storage.shutil, "rmtree", lambda *_a, **_k: None)
        client.delete(f"/tasks/{tid}")
        assert folder.exists()
    assert client.get(f"/tasks/{tid}").status_code == 404
    keep, _ = run(client, "protect-pdf", [("y.pdf", make_pdf(), "application/pdf")], {"password": "abcd"})
    cleanup.delete_expired()
    assert not folder.exists() and not work.exists()
    assert other.exists() and client.get(f"/tasks/{keep}/download").status_code == 200
    other.rmdir()


@pytest.mark.skipif(os.name == "nt", reason="the stand-in for Ghostscript is a shell script")
def test_engine_ends_its_helpers_and_files_with_the_app(tmp_path):
    """The app is killed in the middle of a job: its stdin pipe closes, and nothing may stay behind."""
    slow = tmp_path / "gs"
    slow.write_text(f'#!/bin/sh\necho $$ > "{tmp_path}/pid"\nexec sleep 60\n')
    slow.chmod(0o755)
    data = tmp_path / "data"
    (data / "tmp").mkdir(parents=True)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {**os.environ, "PORT": str(port), "DATA_DIR": str(data), "TMPDIR": str(data / "tmp"), "GS_PATH": str(slow), "ACCESS_KEY": ""}
    engine = subprocess.Popen([sys.executable, "desktop_entry.py"], cwd=Path(__file__).parents[1], env=env, stdin=subprocess.PIPE)
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as api:
            for _ in range(100):
                try:
                    api.get("/health")
                    break
                except httpx.TransportError:
                    time.sleep(0.1)
            tid = api.post("/tasks", json={"tool": "compress-pdf"}).json()["id"]
            api.post(f"/tasks/{tid}/files", files=[("files", ("سري.pdf", make_pdf(), "application/pdf"))])
            api.post(f"/tasks/{tid}/process", json={})
            for _ in range(100):
                if (tmp_path / "pid").exists() and (tmp_path / "pid").read_text().strip():
                    break
                time.sleep(0.1)
        helper = int((tmp_path / "pid").read_text())
        os.kill(helper, 0)
        engine.stdin.close()
        engine.wait(10)
        with pytest.raises(ProcessLookupError):
            os.kill(helper, 0)
        assert not data.exists()
    finally:
        engine.kill()


@pytest.mark.parametrize("installed", ["تركي/Programs/tessdata", "برامجي/tessdata"])
def test_tesseract_never_sees_an_arabic_path(tmp_path, monkeypatch, installed):
    """On Windows it can't open one, and a user named in Arabic has one everywhere."""
    from app.tools import ocr_engine

    data, temp = tmp_path / installed, tmp_path / "تركي" / "data" / "tmp"
    data.mkdir(parents=True)
    (data / "ara.traineddata").write_text("x")
    work = temp / "warqly-job-1"
    work.mkdir(parents=True)
    monkeypatch.setenv("TESSDATA_PREFIX", str(data))
    monkeypatch.setattr(tempfile, "tempdir", str(temp))
    seen = {}
    monkeypatch.setattr(ocr_engine, "run_command", lambda args, timeout, **place: seen.update(args=args[1:], **place))
    ocr_engine.page_to_pdf(work / "page-0.jpg", "ara")
    given = [*seen["args"], seen["env"]["TESSDATA_PREFIX"]]
    assert all(a.isascii() for a in given), given
    assert (seen["cwd"] / given[-1] / "ara.traineddata").exists()


def _photo(path, light):
    """Paper with a hand's shadow across it, ink, blue, and light pencil."""
    from PIL import Image, ImageChops, ImageDraw

    page = Image.new("RGB", (800, 600), (206, 200, 188))
    draw = ImageDraw.Draw(page)
    for y, colour in ((100, (40, 40, 45)), (200, (50, 70, 160)), (300, light)):
        draw.rectangle((100, y, 700, y + 12), fill=colour)
    shadow = Image.linear_gradient("L").rotate(90).resize(page.size).point(lambda v: 150 + v * 105 // 255)
    ImageChops.multiply(page, Image.merge("RGB", (shadow,) * 3)).save(path, quality=95)


def test_a_photographed_page_comes_out_white_and_keeps_its_pencil(tmp_path):
    from PIL import Image

    from app.tools.images import cleaned

    _photo(tmp_path / "p.jpg", light=(182, 177, 166))
    page = cleaned(Image.open(tmp_path / "p.jpg"))
    paper = [page.getpixel((x, 450)) for x in (120, 400, 680)]
    assert min(min(p) for p in paper) > 238, paper  # as white under the shadow as beside it
    for x in (120, 400, 680):
        assert max(page.getpixel((x, 106))) < 70
        r, _, b = page.getpixel((x, 206))
        assert b > r + 60, "blue ink stays blue"
        assert page.getpixel((x, 306))[0] < 235, "light pencil can still be seen"


def test_iphone_photos_and_turned_photos(client, tmp_path):
    from PIL import Image
    from pillow_heif import register_heif_opener

    register_heif_opener()
    upright = Image.new("RGB", (300, 400), "white")
    upright.paste("black", (0, 0, 300, 90))
    upright.save(tmp_path / "a.heic", quality=70)
    turned = Image.Exif()
    turned[0x0112] = 6
    upright.rotate(90, expand=True).save(tmp_path / "b.jpg", exif=turned)
    files = [(n, (tmp_path / n).read_bytes(), "image/jpeg") for n in ("a.heic", "b.jpg")]
    tid, _ = run(client, "jpg-to-pdf", files, {"pageSize": "fit", "margin": 0})
    doc = pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content)
    assert [tuple(map(round, p.rect.br)) for p in doc] == [(300, 400), (300, 400)]
    for page in doc:
        pix = page.get_pixmap()
        assert pix.pixel(150, 30)[0] < 40 and pix.pixel(150, 300)[0] > 215
    run(client, "jpg-to-pdf", [("x.jpg", b"not a picture", "image/jpeg")], expect="failed")


@pytest.mark.parametrize("size", [1, 2])
def test_a_hands_shadow_leaves_no_edge_and_a_black_heading_stays_dark(size):
    from PIL import Image, ImageChops, ImageDraw, ImageFilter

    from app.tools.images import cleaned

    page = Image.new("RGB", (1600, 2200), (214, 208, 196))
    ImageDraw.Draw(page).rectangle((100, 100, 1500, 500), fill=(30, 30, 34))
    shadow = Image.new("L", page.size, 255)
    ImageDraw.Draw(shadow).rectangle((0, 1200, 800, 2200), fill=125)
    shadow = shadow.filter(ImageFilter.GaussianBlur(60))
    page = ImageChops.multiply(page, Image.merge("RGB", (shadow,) * 3)).resize((1600 // size, 2200 // size))
    page = cleaned(page).resize((1600, 2200))
    assert min(min(page.getpixel((x, 1800))) for x in range(100, 1500, 20)) > 225, "the edge of the shadow is gone too"
    assert max(page.getpixel((800, 300))) < 160


@pytest.mark.parametrize("rtl", [True, False])
def test_handout_puts_the_first_slide_where_reading_starts(client, rtl):
    slides = pymupdf.open()
    for n in range(6):
        slides.new_page(width=960, height=540).insert_text((400, 300), f"S{n + 1}", fontsize=90)
    pdf = slides.tobytes()

    def handout(**opts):
        tid, _ = run(client, "slides-handout", [("محاضرة.pdf", pdf, "application/pdf")], {"rtl": rtl, **opts})
        doc = pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content)
        return doc, {w[4]: ((w[0] + w[2]) / 2, (w[1] + w[3]) / 2) for w in doc[0].get_text("words")}

    doc, at = handout(layout="four")
    assert doc.page_count == 2 and doc[0].rect.width > doc[0].rect.height  # wide slides turn the sheet
    assert (at["S1"][0] > at["S2"][0]) is rtl and abs(at["S1"][1] - at["S2"][1]) < 1 and at["S3"][1] > at["S1"][1]
    doc, at = handout(layout="three-lines")
    assert doc.page_count == 2 and (at["S1"][0] > doc[0].rect.width / 2) is rtl
    doc, at = handout(layout="two-lines")
    assert doc.page_count == 3 and list(at) == ["S1", "S2"]
    assert handout(layout="two-lines", preview=True)[0].page_count == 1


@pytest.mark.skipif(not (TOOLS["ocr-pdf"].is_available() and TOOLS["compress-pdf"].is_available()), reason="needs Tesseract and Ghostscript")
def test_text_that_copies_as_rubbish_is_repaired(client, tmp_path):
    import pikepdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_htmlbox(pymupdf.Rect(60, 60, 535, 400), "<p style='direction:rtl;font-size:20px'>تهدف هذه الدراسة إلى التعرف على واقع إدارة المعرفة في المكتبات الجامعية</p>")
    doc.save(tmp_path / "ok.pdf")
    with pikepdf.open(tmp_path / "ok.pdf") as broken:  # the font no longer says which letter each shape is
        for obj in broken.objects:
            if isinstance(obj, pikepdf.Dictionary) and "/ToUnicode" in obj:
                del obj["/ToUnicode"]
        broken.save(tmp_path / "broken.pdf")

    def found(data):
        text = "".join(pymupdf.open(stream=data)[0].get_text().split())
        return sum(word in text or word[::-1] in text for word in ("الدراسة", "التعرف", "المعرفة", "المكتبات"))

    data = (tmp_path / "broken.pdf").read_bytes()
    assert found(data) == 0
    tid, _ = run(client, "ocr-pdf", [("بحث.pdf", data, "application/pdf")], {"lang": "ara", "repair": True})
    fixed = client.get(f"/tasks/{tid}/download").content
    assert found(fixed) >= 3
    before, after = (pymupdf.open(stream=d)[0].get_pixmap(dpi=100) for d in (data, fixed))
    off = sum(abs(a - b) > 90 for a, b in zip(before.samples, after.samples))
    assert off < len(before.samples) * 0.01, "the page looks the same"


def test_two_files_of_one_name_both_come_back(client):
    files = [("محاضرة.pdf", _page(f"file {n}"), "application/pdf") for n in ("one", "two")]
    tid, _ = run(client, "compress-pdf", files)
    with zipfile.ZipFile(io.BytesIO(client.get(f"/tasks/{tid}/download").content)) as zf:
        texts = [pymupdf.open(stream=zf.read(name))[0].get_text().strip() for name in zf.namelist()]
        assert len(set(zf.namelist())) == 2
    assert texts == ["file one", "file two"]


def _page(text, **where):
    doc = pymupdf.open()
    doc.new_page().insert_text((60, 60), text)
    return doc.tobytes()


def test_excel_keeps_phone_and_id_numbers_whole():
    from app.tools.pdf_extra import _number

    assert [_number(t) for t in ("0551234567", "0012", "4111222233334444555", "3,14", "1_000", "")] == \
        ["0551234567", "0012", "4111222233334444555", "3,14", "1_000", ""]
    assert [_number(t) for t in ("12", "١٬٢٥٠", "1,250,000.5", "-37", "0.5", "٣٫٥")] == [12, 1250, 1250000.5, -37, 0.5, 3.5]


def test_redaction_says_when_a_page_is_only_a_picture(client):
    doc = pymupdf.open(stream=_page("name Salem"))
    page = doc.new_page()
    page.insert_image(page.rect, stream=pymupdf.open(stream=_page("name Salem"))[0].get_pixmap().tobytes("jpg"))
    files = [("a.pdf", doc.tobytes(), "application/pdf")]
    _, state = run(client, "redact-pdf", files, {"words": "Salem"}, expect="failed")
    assert state["error"] == "picturePages"
    tid, _ = run(client, "redact-pdf", files, {"words": "Salem", "skipPictures": True})
    assert "Salem" not in pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content)[0].get_text()


@pytest.mark.parametrize("html, words", [
    ("<table><tr><td>" + "word " * 3000 + "</td></tr></table>", 3000),  # a cell taller than a page
    ("<p>one</p><p style='font-size:1200px'>A</p><p>two</p>", 3),
    ("<p>" + "word " * 9000 + "</p>", 9000),
])
def test_a_web_page_always_ends_and_keeps_its_words(client, html, words):
    tid, _ = run(client, "html-to-pdf", [("a.html", html.encode(), "text/html")])
    doc = pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content)
    assert words <= sum(len(p.get_text("words")) for p in doc) <= words * 1.4


def test_a_line_before_the_pdf_header_is_accepted(client):
    run(client, "repair-pdf", [("a.pdf", b"\r\n" + _page("hi"), "application/pdf")])
    task = client.post("/tasks", json={"tool": "repair-pdf"}).json()
    assert client.post(f"/tasks/{task['id']}/files", files=[("files", ("a.pdf", b"x" * 2000, "application/pdf"))]).status_code == 400


def test_a_long_job_is_not_deleted_while_it_works(client):
    from app import cleanup
    from app.db import SessionLocal, Task, TaskStatus, utcnow

    with SessionLocal() as db:
        ids = {}
        for status, late in ((TaskStatus.processing, 20), (TaskStatus.done, 20), (TaskStatus.processing, 60 * 25)):
            task = Task(tool="merge-pdf", status=status, expires_at=utcnow() - timedelta(minutes=late))
            db.add(task)
            db.commit()
            ids[status, late] = task.id
        cleanup.delete_expired()
        db.expire_all()
        left = [key for key, id in ids.items() if db.get(Task, id)]
        assert left == [(TaskStatus.processing, 20)]
        db.delete(db.get(Task, ids[left[0]]))
        db.commit()


def test_redaction_reaches_what_a_reader_does_not_see(client):
    """A number set apart by dots, a layer switched off, and the letters written beside the shapes."""
    doc = pymupdf.open(stream=_page("Salem 055.123.4567 or (055) 123-4567 on 2026-12-28"))
    doc[0].insert_text((60, 300), "Salem on a hidden layer", oc=doc.add_ocg("notes", on=False))
    with pikepdf.open(io.BytesIO(doc.tobytes())) as pdf:
        pdf.pages[0].contents_add(b"/Span <</ActualText (Salem \\(secret\\))>> BDC BT /helv 12 Tf 60 400 Td (kept) Tj ET EMC")
        data = io.BytesIO()
        pdf.save(data)
    tid, _ = run(client, "redact-pdf", [("a.pdf", data.getvalue(), "application/pdf")], {"words": "Salem", "phones": True})
    out = client.get(f"/tasks/{tid}/download").content
    with pikepdf.open(io.BytesIO(out)) as pdf:
        streams = b" ".join(o.read_bytes() for o in pdf.objects if isinstance(o, pikepdf.Stream) and o.get("/Subtype") != "/Image")
        assert not list(pdf.Root.OCProperties.D.get("/ON", [])), "the hidden layer is hidden again"
    assert b"Salem" not in streams and b"secret" not in streams
    left = pymupdf.open(stream=out)[0].get_text()
    assert "4567" not in left and "2026-12-28" in left
    from app.tools.pdf_more import PATTERNS
    for number in ("+966 55 123 4567", "966 55 123 4567+"):  # the second is how an Arabic line gives it
        assert re.search(PATTERNS["phones"], number).group() == number


@pytest.mark.parametrize("option, line, kept", [
    ("phones", "IBAN SA03 8000 0000 6080 1016 7519 end", "IBAN SA end"),
    ("phones", "card 4111 1111 1111 1111 end", "card end"),
    ("phones", "call 0551234567 or +966 55 123 4567 on 2026-12-28", "call or on 2026-12-28"),
    ("ids", "3 1023456789 95 88", "3 95 88"),
    ("ids", "no 4111 1111 1111 11 end", "no end"),
    ("ibans", "IBAN SA03 8000 0000 6080 1016 7519 and 0551234567", "IBAN and 0551234567"),
    ("ibans", "IBAN SA0380000000608010167519 end", "IBAN end"),
    ("emails", "to o'brien@mail.com, a+b@x.edu.sa end", "to , end"),
])
def test_redaction_never_leaves_part_of_a_number(client, option, line, kept):
    tid, _ = run(client, "redact-pdf", [("a.pdf", _page(line), "application/pdf")], {option: True})
    assert pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content)[0].get_text().split() == kept.split()


def _book(tag: str) -> bytes:
    doc = pymupdf.open()
    for n in range(1, 5):
        page = doc.new_page()
        page.insert_text((72, 72), f"{tag} text{n}")
        field = pymupdf.Widget()
        field.field_name, field.field_type, field.rect = f"field{n}", pymupdf.PDF_WIDGET_TYPE_TEXT, pymupdf.Rect(72, 100, 300, 120)
        field.field_value = f"value{n}"
        page.add_widget(field)
    doc[0].insert_link({"kind": pymupdf.LINK_GOTO, "page": 2, "from": pymupdf.Rect(72, 60, 200, 80), "to": pymupdf.Point(0, 0)})
    doc.set_toc([[1, "One", 1], [2, "Two", 2], [3, "Three", 3], [1, "Four", 4]])
    return doc.tobytes()


@pytest.mark.parametrize("tool, options, order, toc", [
    ("remove-pages", {"pages": "٢"}, [1, 3, 4], [[1, "One", 1], [2, "Three", 2], [1, "Four", 3]]),
    ("extract-pages", {"pages": "3-4، 1"}, [1, 3, 4], [[1, "One", 1], [2, "Three", 2], [1, "Four", 3]]),
    ("organize-pdf", {"pages": [{"index": 2, "rotate": 90}, {"index": 0, "rotate": 0}]}, [3, 1], [[1, "Three", 1], [1, "One", 2]]),
])
def test_pages_keep_their_bookmarks_fields_and_links(client, tool, options, order, toc):
    tid, _ = run(client, tool, [("a.pdf", _book("a"), "application/pdf")], options)
    data = client.get(f"/tasks/{tid}/download").content
    doc = pymupdf.open(stream=data)
    assert doc.get_toc() == toc
    assert [[w.field_value for w in page.widgets()] for page in doc] == [[f"value{n}"] for n in order]
    assert doc[order.index(1)].get_links()[0]["page"] == order.index(3)
    if tool == "organize-pdf":
        assert doc[0].rotation == 90
    left = everything_in(data)
    assert "Two" not in left and "value2" not in left and "text2" not in left, "nothing of a removed page stays"


def test_bad_page_choices_are_refused(client):
    for tool, options in (("remove-pages", {"pages": "1-4"}), ("extract-pages", {"pages": "5"}), ("extract-pages", {"pages": "x"}),
                          ("organize-pdf", {"pages": []}), ("organize-pdf", {"pages": [{"index": 9}]})):
        _, state = run(client, tool, [("a.pdf", _book("a"), "application/pdf")], options, expect="failed")
        assert state["error"] == "invalidRanges"


def test_merge_keeps_bookmarks_and_fields(client):
    tid, _ = run(client, "merge-pdf", [(f"{t}.pdf", _book(t), "application/pdf") for t in "ab"])
    doc = pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content)
    assert [b[1:] for b in doc.get_toc()] == [[t, n + k] for k in (0, 4) for n, t in enumerate(("One", "Two", "Three", "Four"), 1)]
    assert [[w.field_value for w in page.widgets()] for page in doc] == [[f"value{n}"] for n in (1, 2, 3, 4)] * 2


@pytest.mark.skipif(not TOOLS["ocr-pdf"].is_available(), reason="Tesseract not installed")
def test_ocr_keeps_bookmarks(client):
    tid, _ = run(client, "ocr-pdf", [("a.pdf", _book("some words that are long enough"), "application/pdf")], {"lang": "eng"})
    assert len(pymupdf.open(stream=client.get(f"/tasks/{tid}/download").content).get_toc()) == 4


def test_a_deep_warm_shadow_leaves_no_yellow_and_a_dark_picture_keeps_its_colour():
    from PIL import Image, ImageChops, ImageDraw, ImageFilter

    from app.tools.images import cleaned

    page = Image.new("RGB", (1600, 2200), (250, 246, 236))
    ImageDraw.Draw(page).rectangle((1000, 200, 1500, 700), fill=(20, 30, 90))
    shadow = Image.new("RGB", page.size, "white")
    ImageDraw.Draw(shadow).rectangle((0, 1000, 900, 2200), fill=(80, 74, 64))
    page = cleaned(ImageChops.multiply(page, shadow.filter(ImageFilter.GaussianBlur(60))))
    paper, picture = page.getpixel((400, 1630)), page.getpixel((1250, 450))
    assert max(paper) - min(paper) < 12 and min(paper) > 200, paper
    assert picture[2] > 2 * picture[0], picture
