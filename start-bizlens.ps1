# BizLens one-click local start
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$platform = Join-Path $root "bizlens-platform"
Set-Location $platform

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  BizLens local start" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js is not installed or not in PATH." -ForegroundColor Red
    Write-Host "Download it from https://nodejs.org and try again."
    Read-Host "Press Enter to exit"
    exit 1
}

if (-not (Test-Path "node_modules")) {
    Write-Host "Installing dependencies for the first time..." -ForegroundColor Yellow
    npm install
    if ($LASTEXITCODE -ne 0) {
        Write-Host "npm install failed." -ForegroundColor Red
        Read-Host "Press Enter to exit"
        exit 1
    }
}

$env:ALLOW_SIGNUP = "1"
$env:BYPASS_AUTH = "1"

Write-Host "Starting server (http://localhost:8080)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$platform'; $env:ALLOW_SIGNUP='1'; $env:BYPASS_AUTH='1'; npm run dev:server" -WindowStyle Normal

Write-Host "Starting web app (http://localhost:5173)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$platform'; npm run dev:web" -WindowStyle Normal

Write-Host "Waiting for servers to boot..." -ForegroundColor Yellow
Start-Sleep -Seconds 6

Write-Host "Opening browser..." -ForegroundColor Green
Start-Process "http://localhost:5173"

Write-Host "Both terminals are open. Close them to stop BizLens." -ForegroundColor Cyan
