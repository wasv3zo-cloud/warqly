"""
A Windows job object: every program in it ends when the process that made it does, however that happens.

Programs started by a member join by themselves (LibreOffice starts a second one). Word, Excel and PowerPoint
are started by Windows, not by us, so they are added by process id.
"""
from __future__ import annotations

import ctypes
import os
from ctypes import wintypes

KILL_ON_CLOSE = 0x2000


class _Limits(ctypes.Structure):  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    _fields_ = [
        ("process_time", ctypes.c_int64), ("job_time", ctypes.c_int64), ("flags", ctypes.c_uint32),
        ("min_set", ctypes.c_size_t), ("max_set", ctypes.c_size_t), ("processes", ctypes.c_uint32),
        ("affinity", ctypes.c_size_t), ("priority", ctypes.c_uint32), ("scheduling", ctypes.c_uint32),
        ("io", ctypes.c_uint64 * 6), ("memory", ctypes.c_size_t * 4),
    ]


class Job:
    """Never closed on purpose: Windows closes it when this process ends, and that is what ends the others."""

    def __init__(self) -> None:
        self.api = ctypes.WinDLL("kernel32", use_last_error=True)
        for name, result, args in (
            ("CreateJobObjectW", wintypes.HANDLE, [ctypes.c_void_p, wintypes.LPCWSTR]),
            ("SetInformationJobObject", wintypes.BOOL, [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]),
            ("AssignProcessToJobObject", wintypes.BOOL, [wintypes.HANDLE, wintypes.HANDLE]),
            ("OpenProcess", wintypes.HANDLE, [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]),
            ("CloseHandle", wintypes.BOOL, [wintypes.HANDLE]),
        ):
            function = getattr(self.api, name)
            function.restype, function.argtypes = result, args
        self.handle = self.api.CreateJobObjectW(None, None)
        self._flags(KILL_ON_CLOSE)

    def _flags(self, flags: int) -> None:
        limits = _Limits(flags=flags)
        self.api.SetInformationJobObject(self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits))

    def add(self, pid: int) -> bool:
        process = self.api.OpenProcess(0x0101, False, pid)  # may set quotas and terminate
        if not process:
            return False
        added = self.api.AssignProcessToJobObject(self.handle, process)
        self.api.CloseHandle(process)
        return bool(added)

    def let_go(self) -> None:
        """The members now outlive this process."""
        self._flags(0)


def end_children_with_me() -> Job | None:
    if os.name != "nt":
        return None
    job = Job()
    job.add(os.getpid())
    return job
