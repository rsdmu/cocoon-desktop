#Requires -Version 7.4
<#
.SYNOPSIS
  Builds the Windows installer of Cocoon, on a Windows of the same kind (x64 or arm64).
.DESCRIPTION
  First: npm ci, python packaging\fetch_runtimes.py --platforms windows-x64, python packaging\bundle_runtimes.py.
  With WINDOWS_SIGN_CERT_THUMBPRINT set, the programs and the installer are signed.
#>
param(
  [ValidateSet("small", "medium", "large")]
  [string]$Tier = "small",
  [ValidateSet("x64", "arm64")]
  [string]$Arch = "x64",
  [string]$DataRoot = "",
  [string]$Variant = "",
  [switch]$SkipModelIfMissing
)

$ErrorActionPreference = "Stop"
# A command that fails stops all: without this, the installer would be made of what was there before.
$PSNativeCommandUseErrorActionPreference = $true

$Platform = "windows-$Arch"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
if (-not $DataRoot) { $DataRoot = Resolve-Path (Join-Path $RepoRoot "..\data") }
$StageDir = Join-Path $RepoRoot "packaging\staging\$Platform-$Tier"
$DistDir = Join-Path $RepoRoot "packaging\dist"
$WinAppDir = Join-Path $RepoRoot "packaging\staging\app-$Platform-$Tier"
$SetupName = "Cocoon-$Tier-win32-$Arch-setup.exe"
$Setup = Join-Path $DistDir $SetupName
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

function Invoke-Sign([string[]]$Files) {
  if ($env:WINDOWS_SIGN_CERT_THUMBPRINT) {
    signtool sign /sha1 $env:WINDOWS_SIGN_CERT_THUMBPRINT /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 @Files
  }
}

Push-Location $RepoRoot
try {
  $AppVersion = (Get-Content "package.json" -Raw | ConvertFrom-Json).version

  Write-Host "==> Building the workspace ($Platform, $Tier)..."
  npm run build
  python packaging\generate_notices.py

  $StageArgs = @("--platform", $Platform, "--tier", $Tier, "--data-root", $DataRoot, "--out", $StageDir)
  if ($Variant) { $StageArgs += @("--variant", $Variant) }
  if ($SkipModelIfMissing) { $StageArgs += "--skip-model-if-missing" }
  python packaging\stage_bundle.py @StageArgs

  Write-Host "==> Putting the app together..."
  if (Test-Path $WinAppDir) { Remove-Item -Recurse -Force $WinAppDir }
  # npm installs Electron without its program: this fetches it, checked, unless it is there.
  node node_modules\electron\install.js
  $ElectronDist = Join-Path $RepoRoot "node_modules\electron\dist"
  Copy-Item -Recurse $ElectronDist $WinAppDir
  Rename-Item (Join-Path $WinAppDir "electron.exe") "Cocoon.exe"
  $CocoonExe = Join-Path $WinAppDir "Cocoon.exe"
  $ResDir = Join-Path $WinAppDir "resources"
  Remove-Item -Force (Join-Path $ResDir "default_app.asar")
  # The staged folder is the resources folder: app, plugins, word, runtimes, models, notices.
  Copy-Item -Recurse -Force (Join-Path $StageDir "*") $ResDir
  # Those that the engine asks for, beside the window too.
  Copy-Item -Force (Join-Path $ResDir "bin\*") $WinAppDir -Include "vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll", "concrt140.dll", "vcomp140.dll"

  $Tools = Join-Path $RepoRoot "packaging\windows"
  npm ci --prefix $Tools --no-audit --no-fund
  & (Join-Path $Tools "node_modules\rcedit\bin\rcedit-x64.exe") $CocoonExe `
    --set-icon packages\desktop\assets\icon\cocoon.ico --set-file-version $AppVersion --set-product-version $AppVersion `
    --set-version-string ProductName Cocoon --set-version-string FileDescription Cocoon --set-version-string OriginalFilename Cocoon.exe `
    --set-version-string InternalName Cocoon --set-version-string CompanyName "Cocoon Contributors" --set-version-string LegalCopyright "Cocoon Contributors, Apache-2.0"
  Invoke-Sign @($CocoonExe, (Join-Path $ResDir "bin\llama-server.exe"), (Join-Path $ResDir "bin\tesseract.exe"), (Join-Path $ResDir "python_env\python.exe"))

  Write-Host "==> Packing the installer..."
  $env:COCOON_TIER = $Tier
  $env:COCOON_STAGE_DIR = $StageDir
  & (Join-Path $Tools "node_modules\.bin\electron-builder.cmd") --projectDir packages\desktop --config electron-builder.nsis.yml --win nsis "--$Arch" --prepackaged $WinAppDir
  Move-Item -Force (Join-Path $RepoRoot "packages\desktop\out\windows\$SetupName") $Setup
  Invoke-Sign @($Setup)

  $Hash = (Get-FileHash -Algorithm SHA256 $Setup).Hash.ToLower()
  "$Hash  $SetupName" | Set-Content "$Setup.sha256"
  $Meta = @{
    version         = $AppVersion
    platform        = $Platform
    tier            = $Tier
    llamaCppRelease = "b13171"
    artifact        = $SetupName
    downloadBytes   = (Get-Item $Setup).Length
    installedBytes  = (Get-ChildItem -Recurse -File $WinAppDir | Measure-Object -Property Length -Sum).Sum
    sha256          = $Hash
    signingStatus   = $env:WINDOWS_SIGN_CERT_THUMBPRINT ? "signed_authenticode" : "unsigned"
  } | ConvertTo-Json -Depth 4
  $Meta | Set-Content (Join-Path $DistDir "build-windows-$Arch-$Tier.json")
  Write-Host $Meta
  Remove-Item -Recurse -Force $StageDir, $WinAppDir
} finally {
  Pop-Location
}
