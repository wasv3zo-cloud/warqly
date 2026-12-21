<#
  Builds the Warqly desktop installer for Windows: desktop\dist\Warqly-Setup-<version>.exe

  Needs on this computer (once):
    - Python 3.12+  (python.org, tick "Add to PATH")
    - Node.js LTS   (nodejs.org)
    - Tesseract     (github.com/UB-Mannheim/tesseract/wiki, tick Arabic under "Additional language data")
    - Ghostscript   (ghostscript.com, 64-bit)
  Tesseract and Ghostscript are copied into the installer, so users of the app don't need them.

  Run:  .\build-windows.bat
#>
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
function Step($n, $text) { Write-Host "`n[$n/5] $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`n[!] $text" -ForegroundColor Red; exit 1 }

# ---------------------------------------------------------------- checks --
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { Fail "Python not found." }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { Fail "Node.js not found." }

$tessDir = "C:\Program Files\Tesseract-OCR"
if (-not (Test-Path "$tessDir\tesseract.exe")) { Fail "Tesseract not found in $tessDir." }
if (-not (Test-Path "$tessDir\tessdata\ara.traineddata")) { Fail "Tesseract is installed without Arabic. Re-run its installer and tick Arabic." }

$gsBin = Get-ChildItem "C:\Program Files\gs\gs*\bin\gswin64c.exe" -ErrorAction SilentlyContinue |
         Sort-Object FullName -Descending | Select-Object -First 1
if (-not $gsBin) { Fail "Ghostscript (64-bit) not found in C:\Program Files\gs." }

# ------------------------------------------------------------------- web --
Step 1 "Building the interface"
Push-Location "$root\web"
npm.cmd ci; if ($LASTEXITCODE) { Fail "npm ci failed (web)." }
npm.cmd run export; if ($LASTEXITCODE) { Fail "Static export failed." }
Pop-Location

# ------------------------------------------------------------------- api --
Step 2 "Packaging the processing engine (Python)"
Push-Location "$root\api"
if (-not (Test-Path ".build-venv")) { python -m venv .build-venv }
.\.build-venv\Scripts\python -m pip install --upgrade pip | Out-Null
.\.build-venv\Scripts\python -m pip install -r requirements.txt pyinstaller==6.22.3
if ($LASTEXITCODE) { Fail "pip install failed." }
.\.build-venv\Scripts\pyinstaller warqly-api.spec --noconfirm --log-level WARN
if ($LASTEXITCODE) { Fail "PyInstaller failed." }
Pop-Location

# ---------------------------------------------------------------- vendor --
Step 3 "Copying Tesseract (Arabic + English) and Ghostscript"
$vendor = "$root\desktop\vendor"
Remove-Item "$vendor\tesseract", "$vendor\gs" -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory "$vendor\tesseract\tessdata\configs", "$vendor\gs\bin" -Force | Out-Null
Copy-Item "$tessDir\*.exe", "$tessDir\*.dll" "$vendor\tesseract"
# pdf.ttf and configs\pdf are needed to write searchable PDFs.
foreach ($f in "ara.traineddata", "eng.traineddata", "osd.traineddata", "pdf.ttf") {
  if (Test-Path "$tessDir\tessdata\$f") { Copy-Item "$tessDir\tessdata\$f" "$vendor\tesseract\tessdata" }
}
Copy-Item "$tessDir\tessdata\configs\*" "$vendor\tesseract\tessdata\configs" -ErrorAction SilentlyContinue
Copy-Item "$($gsBin.DirectoryName)\*" "$vendor\gs\bin"

# --------------------------------------------------------------- desktop --
Step 4 "Installing Electron"
Push-Location "$root\desktop"
npm.cmd ci; if ($LASTEXITCODE) { Fail "npm ci failed (desktop)." }

Step 5 "Creating the installer"
npm.cmd run dist:win; if ($LASTEXITCODE) { Fail "electron-builder failed." }
Pop-Location

$setup = Get-ChildItem "$root\desktop\dist\Warqly-Setup-*.exe" | Select-Object -First 1
Write-Host "`nDone: $($setup.FullName)" -ForegroundColor Green
explorer.exe "/select,`"$($setup.FullName)`""
