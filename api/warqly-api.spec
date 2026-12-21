# PyInstaller recipe for the desktop API:  pyinstaller warqly-api.spec --noconfirm
# Produces dist/warqly-api/ (one folder: starts faster than a single packed exe).
from PyInstaller.utils.hooks import collect_submodules

hidden = collect_submodules("uvicorn") + collect_submodules("app")

a = Analysis(
    ["desktop_entry.py"],
    pathex=["."],
    hiddenimports=hidden,
    excludes=["tkinter", "celery", "boto3", "psycopg", "pytest"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="warqly-api", console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="warqly-api", upx=False)
