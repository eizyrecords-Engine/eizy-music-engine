@echo off
cd /d "%~dp0"
where py >nul 2>&1
if errorlevel 1 (
    python start_studio.py --open
) else (
    py -3 start_studio.py --open
)
if errorlevel 1 pause
