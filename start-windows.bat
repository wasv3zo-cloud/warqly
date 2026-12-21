@echo off
rem Starts Warqly on Windows: the API (Python) and the website (Node.js), each in its own window.
rem First run installs everything; later runs start in seconds.
setlocal
cd /d "%~dp0"

where python >nul 2>nul || (echo [!] Python not found. Install it from https://www.python.org and tick "Add to PATH". & pause & exit /b 1)
where npm.cmd >nul 2>nul || (echo [!] Node.js not found. Install the LTS version from https://nodejs.org & pause & exit /b 1)

if not exist "api\.venv\Scripts\python.exe" (
    echo [1/3] Creating the Python environment for the API...
    python -m venv api\.venv || (pause & exit /b 1)
    api\.venv\Scripts\python -m pip install --upgrade pip >nul
    api\.venv\Scripts\python -m pip install -r api\requirements.txt || (pause & exit /b 1)
)

if not exist "web\node_modules" (
    echo [2/3] Installing website packages...
    pushd web
    call npm.cmd install || (popd & pause & exit /b 1)
    popd
)

echo [3/3] Starting...
start "Warqly API (keep open)" cmd /k "cd /d api && .venv\Scripts\python -m uvicorn app.main:app --port 8000"
start "Warqly Website (keep open)" cmd /k "cd /d web && npm.cmd run dev"

echo Waiting for the website to start...
timeout /t 8 /nobreak >nul
start "" http://localhost:3000/ar
echo.
echo Website: http://localhost:3000   API: http://localhost:8000/health
echo Close the two windows to stop.
pause
