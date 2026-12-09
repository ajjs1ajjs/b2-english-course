# Builds the portable Windows executable into portable\.
# Requirements: Python 3 with pyinstaller, the course already built (node build.mjs).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$python = if ($env:PYTHON) { $env:PYTHON } else { "py" }

& $python -m PyInstaller `
  --noconfirm --clean --onefile --windowed `
  --name "B2-English-Course" `
  --icon "$root\app\icon.ico" `
  --add-data "$root\app;app" `
  --add-data "$root\dist;dist" `
  --add-data "$root\VERSION;." `
  --distpath "$root\portable" `
  --workpath "$root\build\pyinstaller" `
  --specpath "$root\build" `
  "$root\app.py"

Write-Host "Done: $root\portable\B2-English-Course.exe"
