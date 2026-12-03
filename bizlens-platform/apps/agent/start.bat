@echo off
cd /d "%~dp0"
if not exist settings.json (
  echo Copy settings.example.json to settings.json and fill it in first.
  pause
  exit /b 1
)
node src\index.js
pause
