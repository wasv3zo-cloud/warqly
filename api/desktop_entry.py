"""
Entry point for the desktop app's engine.

The Electron shell starts this program with PORT, DATA_DIR, CORS_ORIGINS and
tool paths in the environment, and keeps its stdin open. When the app exits,
even if it crashes, stdin closes: this process then stops its helper programs,
deletes the copies of the user's files and shuts itself down.
"""
import os
import shutil
import sys
import threading


def _exit_when_parent_dies() -> None:
    try:
        while sys.stdin.read(1024):
            pass
    except Exception:
        pass
    try:
        from app.config import settings
        from app.db import engine
        from app.tools.base import stop_programs

        stop_programs()
        engine.dispose()  # Windows deletes no open file
        if os.environ.get("DATA_DIR"):  # the folder the app made for this run, never a default one
            shutil.rmtree(settings.data_dir, ignore_errors=True)
    finally:
        os._exit(0)


def main() -> None:
    import uvicorn

    from app.main import app
    from app.winjob import end_children_with_me

    if sys.stdin is not None:  # started by the app
        main.job = end_children_with_me()  # kept: letting go of it would end this process
        threading.Thread(target=_exit_when_parent_dies, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8765")), log_level="warning")


if __name__ == "__main__":
    main()
