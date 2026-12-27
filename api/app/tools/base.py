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


_running: set[subprocess.Popen] = set()


def run_program(args: list[str], timeout: int, **place) -> bytes:
    """Like `subprocess.run(check=True)`, but `stop_programs` can end it from another thread. Returns its output.
    `place`: its cwd and env, when they matter."""
    # stdin: the engine is always reading its own, and on Windows a helper sharing it would wait forever.
    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **place) as program:
        _running.add(program)
        try:
            out, err = program.communicate(timeout=timeout)
        except BaseException:
            program.kill()
            raise
        finally:
            _running.discard(program)
    if program.returncode:
        raise subprocess.CalledProcessError(program.returncode, args, out, err)
    return out


def stop_programs() -> None:
    """Ends every helper still at work, so it lets go of the user's files."""
    for program in list(_running):
        program.kill()
        program.wait()


def gs_output(dest: Path) -> str:
    """Ghostscript reads % in an output name as a page number: "50%.pdf" would fail."""
    return "-sOutputFile=" + str(dest).replace("%", "%%")


def run_command(args: list[str], timeout: int = 180, **place) -> None:
    """Runs an external program; raises on failure or timeout without leaking its output to users."""
    try:
        run_program(args, timeout, **place)
    except subprocess.TimeoutExpired as exc:
        raise ToolUserError("timeout") from exc
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(exc.stderr.decode(errors="replace")[-2000:]) from exc
