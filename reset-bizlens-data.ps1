# BizLens reset local data
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$platform = Join-Path $root "bizlens-platform"
$data = Join-Path $platform "data\pgdata"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  BizLens reset local data" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "This will delete all local data in:"
Write-Host "  $data"
Write-Host "The next start will let you sign up again."
Write-Host ""

$confirm = Read-Host "Type YES to delete local data"
if ($confirm -ne "YES") {
    Write-Host "Cancelled." -ForegroundColor Yellow
    exit 0
}

if (Test-Path $data) {
    Remove-Item -Recurse -Force $data
    Write-Host "Local data deleted." -ForegroundColor Green
} else {
    Write-Host "No local data folder found." -ForegroundColor Yellow
}

Read-Host "Press Enter to exit"
