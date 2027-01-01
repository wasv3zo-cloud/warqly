<h1 dir="rtl">للمطورين · Contributing</h1>

| Folder | What it holds |
|---|---|
| `web/` | Interface: Next.js static export, and the tools that run inside the page |
| `api/` | Engine: FastAPI with PyMuPDF, pikepdf, Ghostscript and Tesseract |
| `desktop/` | Electron shell, radial menu, start screen, and the `warqly.nsi` installer script |
| `e2e/` | Runs every tool in the real app and checks what is inside the results |

## Run it

```bash
./start-linux.sh          # Linux / macOS
start-windows.bat         # Windows
```

## Test it

```bash
# Engine
cd api
pip install -r requirements-dev.txt
python -m pytest

# Interface
cd web
npm install
npm run export

# Updates
node --test desktop/test/updates.test.js

# Whole app (Linux, with an Electron binary)
export ELECTRON=/path/to/electron
xvfb-run node e2e/tools.cjs
python3 e2e/check.py
xvfb-run node e2e/quick.cjs
xvfb-run node e2e/window.cjs
xvfb-run python3 e2e/offline.py   # fails if anything tries to leave this computer (needs strace)
```

## Build the installer

`./build-kit/build.sh <work folder>` on Linux or WSL. It needs 7z, Node 22, Python 3 and makensis.

The Windows runtime (Electron, Python, Tesseract, Ghostscript) is taken from the published 1.9.0 installer. The result is two files, and a release needs both: the full `Warqly-Setup-x.y.z.exe`, and the small `Warqly-Update-x.y.z-rN.exe` that the app downloads when its own runtime has the same number N (`runtime` in `desktop/package.json`; raise it whenever the runtime changes). Tag the release `vx.y.z`: the list items in its notes are what the app shows as improvements.
