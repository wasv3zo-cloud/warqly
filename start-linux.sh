#!/usr/bin/env bash
# Starts Warqly on Linux/macOS without Docker (SQLite, local files, in-process worker).
set -euo pipefail
cd "$(dirname "$0")"
[ -d api/.venv ] || { python3 -m venv api/.venv && api/.venv/bin/pip install -r api/requirements.txt; }
[ -d web/node_modules ] || (cd web && npm install)
(cd api && .venv/bin/uvicorn app.main:app --port 8000) &
API=$!
trap 'kill $API' EXIT
cd web && npm run dev
