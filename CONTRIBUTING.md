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

# Whole app (Linux, with an Electron binary)
export ELECTRON=/path/to/electron
xvfb-run node e2e/tools.cjs
python3 e2e/check.py
xvfb-run node e2e/quick.cjs
xvfb-run python3 e2e/offline.py   # fails if anything tries to leave this computer (needs strace)
```

## Build the installer

`makensis -DVERSION=x.y.z -DSRC=<app folder> desktop/warqly.nsi`

The Windows runtime (Python, Tesseract, Ghostscript) is not in the repository yet, so the installer cannot be built from a clone alone.
