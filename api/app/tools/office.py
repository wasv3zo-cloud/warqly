"""Word / PowerPoint / Excel → PDF with LibreOffice in headless mode."""
from __future__ import annotations

import uuid
from pathlib import Path

from pydantic import BaseModel

from ..config import settings
from .base import ServerTool, ToolUserError, find_program, run_command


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


def run(inputs: list[Path], workdir: Path, _opts: OfficeOptions) -> list[Path]:
    exe = soffice()
    assert exe, "checked by is_available"
    outputs = []
    for src in inputs:
        # A private profile per run lets several conversions happen at once;
        # LibreOffice otherwise locks its shared profile and refuses to start.
        profile = (workdir / f"lo-{uuid.uuid4().hex}").resolve().as_uri()
        run_command([
            exe, f"-env:UserInstallation={profile}", "--headless", "--norestore",
            "--convert-to", "pdf", "--outdir", str(workdir), str(src),
        ], timeout=240)
        produced = workdir / f"{src.stem}.pdf"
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
    is_available=lambda: soffice() is not None,
)
