"""Shared types for server-side tools."""
from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from pydantic import BaseModel


class ToolUserError(Exception):
    """A problem the user can fix. `code` is translated by the frontend."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class ServerTool:
    slug: str
    extensions: tuple[str, ...]      # accepted input extensions, lower-case with dot
    max_files: int
    max_mb: int                      # free-tier limit per file
    options: type[BaseModel]         # validates the JSON options from the client
    run: Callable[[list[Path], Path, BaseModel], list[Path]]
    is_available: Callable[[], bool] # False when the required program isn't installed


def find_program(explicit: str, *names: str, windows_dirs: tuple[str, ...] = ()) -> str | None:
    """Locates an executable: explicit setting, then PATH, then common Windows install folders."""
    if explicit and Path(explicit).exists():
        return explicit
    for name in names:
        if found := shutil.which(name):
            return found
    for pattern in windows_dirs:
        matches = sorted(Path("C:/").glob(pattern), reverse=True)  # newest version first
        if matches:
            return str(matches[0])
    return None


def run_command(args: list[str], timeout: int = 180) -> None:
    """Runs an external program; raises on failure or timeout without leaking its output to users."""
    try:
        # stdin: the engine is always reading its own, and on Windows a helper sharing it would wait forever.
        subprocess.run(args, check=True, capture_output=True, stdin=subprocess.DEVNULL, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise ToolUserError("timeout") from exc
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(exc.stderr.decode(errors="replace")[-2000:]) from exc
