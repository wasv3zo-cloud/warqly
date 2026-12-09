"""
Entry point for the desktop app's bundled API (built with PyInstaller).

The Electron shell starts this program with PORT, DATA_DIR, CORS_ORIGINS and
tool paths in the environment, and keeps its stdin open. When the app exits —
even if it crashes — stdin closes and this process shuts itself down, so no
orphan server is left running.
"""
import os
import sys
import threading


def _exit_when_parent_dies() -> None:
    try:
        while sys.stdin.read(1024):
            pass
    except Exception:
        pass
    os._exit(0)


def main() -> None:
    import uvicorn

    from app.main import app

    if sys.stdin is not None:
        threading.Thread(target=_exit_when_parent_dies, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8765")), log_level="warning")


if __name__ == "__main__":
    main()
