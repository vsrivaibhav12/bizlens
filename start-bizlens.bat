@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0bizlens-platform"

echo ==========================================
echo   BizLens local start
echo ==========================================

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo Node.js is not installed or not in PATH.
    echo Download it from https://nodejs.org and try again.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing dependencies for the first time...
    call npm install
    if %errorlevel% neq 0 (
        echo npm install failed.
        pause
        exit /b 1
    )
)

set ALLOW_SIGNUP=1
set BYPASS_AUTH=1

echo Starting server (http://localhost:8080)...
start "BizLens Server" cmd /k "set ALLOW_SIGNUP=1 && set BYPASS_AUTH=1 && npm run dev:server"

echo Starting web app (http://localhost:5173)...
start "BizLens Web" cmd /k "npm run dev:web"

echo Waiting for servers to boot...
timeout /t 6 /nobreak >nul

echo Opening browser...
start http://localhost:5173

echo.
echo Both terminals are open. Close them to stop BizLens.
echo.
pause
