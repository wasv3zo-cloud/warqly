"""Word / PowerPoint / Excel → PDF with the installed Microsoft Office, or LibreOffice in headless mode."""
from __future__ import annotations

import logging
import subprocess
import sys
import uuid
from pathlib import Path

from pydantic import BaseModel

from ..config import settings
from . import office_com
from .base import ServerTool, ToolUserError, find_program, run_command

TIMEOUT = 240
log = logging.getLogger(__name__)


class OfficeOptions(BaseModel):
    pass


def _registry_path() -> str:
    """Where LibreOffice's installer says it put itself, for installs outside Program Files."""
    try:
        import winreg
    except ImportError:  # not Windows
        return ""
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            try:
                with winreg.OpenKey(hive, r"SOFTWARE\LibreOffice\UNO\InstallPath", 0, winreg.KEY_READ | view) as key:
                    return str(Path(winreg.QueryValue(key, None)) / "soffice.exe")
            except OSError:
                continue
    return ""


def soffice() -> str | None:
    return find_program(
        settings.soffice_path or _registry_path(), "soffice", "libreoffice",
        windows_dirs=("Program Files*/LibreOffice*/program/soffice.exe",),
    )


def _microsoft(src: Path, dest: Path) -> bool:
    """Converts with Word, Excel or PowerPoint; False if that isn't installed or couldn't do it."""
    if not office_com.app_for(src.suffix.lower()):
        return False
    try:
        subprocess.run([sys.executable, office_com.__file__, str(src.resolve()), str(dest.resolve()), str(TIMEOUT)],
                       check=True, capture_output=True, stdin=subprocess.DEVNULL, timeout=TIMEOUT + 30)  # stdin: see run_command
    except subprocess.CalledProcessError as exc:
        if exc.returncode == office_com.TOO_SLOW:
            raise ToolUserError("timeout") from exc
        log.warning("Microsoft Office failed: %s", exc.stderr.decode(errors="replace")[-2000:])
    except subprocess.TimeoutExpired as exc:
        raise ToolUserError("timeout") from exc
    return dest.exists()


def run(inputs: list[Path], workdir: Path, _opts: OfficeOptions) -> list[Path]:
    outputs = []
    for src in inputs:
        with src.open("rb") as f:  # .docx/.xlsx/.pptx are zip files; an encrypted one is an OLE file
            if src.suffix.lower() in (".docx", ".xlsx", ".pptx") and f.read(4) == b"\xd0\xcf\x11\xe0":
                raise ToolUserError("encrypted")
        produced = workdir / f"{src.stem}.pdf"
        if not _microsoft(src, produced):
            exe = soffice()
            if not exe:
                raise ToolUserError("convertFailed" if office_com.app_for(src.suffix.lower()) else "toolUnavailable")
            # A private profile per run lets several conversions happen at once;
            # LibreOffice otherwise locks its shared profile and refuses to start.
            profile = (workdir / f"lo-{uuid.uuid4().hex}").resolve().as_uri()
            run_command([
                exe, f"-env:UserInstallation={profile}", "--headless", "--norestore",
                "--convert-to", "pdf", "--outdir", str(workdir), str(src),
            ], timeout=TIMEOUT)
        if not produced.exists():
            raise ToolUserError("convertFailed")  # usually a corrupt or password-protected document
        outputs.append(produced)
    return outputs


tool = ServerTool(
    slug="office-to-pdf",
    extensions=(".doc", ".docx", ".odt", ".rtf", ".ppt", ".pptx", ".odp", ".xls", ".xlsx", ".ods"),
    max_files=1,
    max_mb=15,
    options=OfficeOptions,
    run=run,  # type: ignore[arg-type]
    is_available=lambda: any(office_com.app_for(exts[0]) for exts in office_com.APPS) or soffice() is not None,
)
