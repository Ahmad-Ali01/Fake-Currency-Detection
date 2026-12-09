@echo off
title FakeNote Detector Launcher
cd /d "%~dp0"

echo Starting FakeNote Detector...

start "FakeNote Backend" cmd /k "cd /d ""%~dp0backend"" && .venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000"

start "FakeNote Frontend" cmd /k "cd /d ""%~dp0frontend"" && npm.cmd run dev -- --host 127.0.0.1"

echo Waiting for servers...
timeout /t 8 /nobreak >nul

start "" "http://localhost:5173/"

echo FakeNote Detector launched!
exit