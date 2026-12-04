@echo off
setlocal

cd /d "%~dp0bizlens-platform"

echo ==========================================
echo   BizLens reset local data
echo ==========================================
echo This will delete all local data in:
echo   %CD%\data\pgdata
echo.
echo The next start will let you sign up again.
echo.
pause

if exist "data\pgdata" (
    rmdir /s /q "data\pgdata"
    echo Local data deleted.
) else (
    echo No local data folder found.
)

echo.
pause
