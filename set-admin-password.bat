@echo off
setlocal

cd /d "%~dp0bizlens-platform"

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo Node.js is not installed or not in PATH.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing dependencies for the first time...
    call npm install
)

set /p password="Enter new admin password (min 8 chars): "

if "%password%"=="" (
    echo Password cannot be empty.
    pause
    exit /b 1
)

npx tsx scripts/set-admin-password.ts "%password%"
pause
