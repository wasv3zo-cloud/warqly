@echo off
rem Double-click to build the Warqly installer (runs build-windows.ps1 without changing system settings).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-windows.ps1"
pause
