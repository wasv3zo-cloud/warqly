"""API tests: run every server tool through the real HTTP flow."""
import dataclasses
import io
import threading
import time
from datetime import timedelta

import pikepdf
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
                          "redact-pdf", "compare-pdf", "pdf-to-pptx", "pdf-to-pdfa", "html-to-pdf", "merge-pdf"}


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


def test_target_size_stops_at_the_first_step_that_fits(tmp_path, monkeypatch):
    """The sharpest version under the limit wins; Ghostscript is replaced by fixed sizes."""
    from app.tools import compress

    sizes = iter([900, 700, 450, 300, 200, 100])  # bytes written by each step, best quality first
    calls = []

    def fake_gs(_gs, _src, dest, preset, dpi=None):
        calls.append((preset, dpi))
        dest.write_bytes(b"x" * next(sizes))

    monkeypatch.setattr(compress, "_gs", fake_gs)
    src = tmp_path / "in.pdf"
    src.write_bytes(b"x" * 1000)
    dest = tmp_path / "out.pdf"
    compress._to_target("gs", src, dest, 500, tmp_path)
    assert dest.stat().st_size == 450 and len(calls) == 3

    # A limit no step reaches hands back the smallest file made, never the original.
    sizes = iter([900, 700, 450, 300, 200, 100])
    calls.clear()
    compress._to_target("gs", src, dest, 50, tmp_path)
    assert dest.stat().st_size == 100 and len(calls) == len(compress.TARGET_STEPS)

    # A file already under the limit is copied untouched.
    calls.clear()
    compress._to_target("gs", src, dest, 5000, tmp_path)
    assert dest.read_bytes() == src.read_bytes() and not calls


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
