"""
Word / Excel / PowerPoint file → PDF with the Microsoft Office installed on this Windows machine.

Runs as its own program (`python office_com.py <in> <out.pdf> <seconds>`), so a stuck Office can't take the
engine with it. Windows the user already has open are left alone.
"""
from __future__ import annotations

import os
import subprocess
import sys
import threading
from pathlib import Path

APPS = {  # extensions → name in the registry, program
    (".doc", ".docx", ".odt", ".rtf"): ("Word.Application", "WINWORD.EXE"),
    (".xls", ".xlsx", ".ods"): ("Excel.Application", "EXCEL.EXE"),
    (".ppt", ".pptx", ".odp"): ("PowerPoint.Application", "POWERPNT.EXE"),
}
TOO_SLOW = 3  # exit code


def app_for(ext: str) -> tuple[str, str] | None:
    """The installed Office program that opens this kind of file."""
    try:
        import winreg
    except ImportError:  # not Windows
        return None
    app = next((a for exts, a in APPS.items() if ext in exts), None)
    try:
        winreg.CloseKey(winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, rf"{app[0]}\CLSID"))
    except (OSError, TypeError):
        return None
    return app


def _running(program: str) -> set[str]:
    out = subprocess.run(["tasklist", "/FI", f"IMAGENAME eq {program}", "/FO", "CSV", "/NH"],
                         capture_output=True, text=True, errors="replace", creationflags=0x08000000).stdout  # no console window
    return {line.split('","')[1] for line in out.splitlines() if '","' in line}


def convert(src: Path, dest: Path, seconds: float) -> None:
    from comtypes.client import CreateObject

    sys.path.append(str(Path(__file__).parents[1]))  # run as a program, not as part of the package
    from winjob import Job

    name, program = app_for(src.suffix.lower())
    before = _running(program)
    app = CreateObject(name, dynamic=True)
    ours = _running(program) - before  # empty when PowerPoint was already open: it runs only once
    job = Job()  # if this program is stopped, the Office it started stops too
    for pid in ours:
        job.add(int(pid))

    def give_up() -> None:
        for pid in ours:
            subprocess.run(["taskkill", "/F", "/PID", pid], capture_output=True, creationflags=0x08000000)
        os._exit(TOO_SLOW)

    timer = threading.Timer(seconds, give_up)
    timer.daemon = True
    timer.start()
    try:
        app.AutomationSecurity = 3  # never run a document's macros
        # The password "-" makes Office refuse a protected file instead of asking in a hidden window.
        if name.startswith("Word"):
            app.DisplayAlerts = 0
            doc = app.Documents.Open(str(src), False, True, False, "-")
            try:
                doc.ExportAsFixedFormat(str(dest), 17)
            finally:
                doc.Close(0)
        elif name.startswith("Excel"):
            app.DisplayAlerts = False
            doc = app.Workbooks.Open(str(src), 0, True, 5, "-")
            try:
                doc.ExportAsFixedFormat(0, str(dest))
            finally:
                doc.Close(False)
        else:
            doc = app.Presentations.Open(str(src), -1, 0, 0)
            try:
                doc.SaveAs(str(dest), 32)
            finally:
                doc.Close()
    finally:
        if ours:
            app.Quit()
        job.let_go()  # it closes in its own time


if __name__ == "__main__":
    convert(Path(sys.argv[1]), Path(sys.argv[2]), float(sys.argv[3]))
