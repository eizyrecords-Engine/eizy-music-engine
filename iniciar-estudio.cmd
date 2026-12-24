@echo off
cd /d "%~dp0"
py -3 -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>&1
if not errorlevel 1 (
    py -3 start_studio.py --open
    if errorlevel 1 pause
    exit /b
)
python -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>&1
if not errorlevel 1 (
    python start_studio.py --open
    if errorlevel 1 pause
    exit /b
)
start "" "%~dp0studio\index.html"
