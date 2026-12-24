<#
.SYNOPSIS
  Reproducible Windows (x64 or arm64) offline installer builder for Cocoon.
.DESCRIPTION
  Builds the workspace, stages the pinned llama.cpp b13171 Windows
  CPU runtime (llama-server.exe + DLLs), manifests/models.v1.json,
  bundled Apache-2.0 GGUF tier model (and PLE SSD shard for Large), tessdata_fast EN/FR,
  Python/Node adapters, and assembles a portable ZIP and optional NSIS setup installer.
  Requires Windows 11 host; signs via Azure Trusted Signing / signtool when configured.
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

$Platform = "windows-$Arch"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
if ([string]::IsNullOrWhiteSpace($DataRoot)) {
  $DataRoot = Resolve-Path (Join-Path $RepoRoot "..\data")
}
$StageDir = Join-Path $RepoRoot "packaging\staging\$Platform-$Tier"
$DistDir = Join-Path $RepoRoot "packaging\dist"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$PkgJson = Get-Content (Join-Path $RepoRoot "package.json") -Raw | ConvertFrom-Json
$AppVersion = $PkgJson.version

Write-Host "==> Building the Cocoon workspace ($Platform, $Tier)..."
Push-Location $RepoRoot
try {
  npm run build
  python packaging\generate_notices.py

  $StageArgs = @(
    "packaging\stage_bundle.py",
    "--platform", $Platform,
    "--tier", $Tier,
    "--data-root", $DataRoot,
    "--out", $StageDir
  )
  if (-not [string]::IsNullOrWhiteSpace($Variant)) {
    $StageArgs += @("--variant", $Variant)
  }
  if ($SkipModelIfMissing) {
    $StageArgs += "--skip-model-if-missing"
  }
  & python @StageArgs

  Write-Host "==> Assembling Windows $Arch portable directory..."
  $WinAppDir = Join-Path $DistDir "Cocoon-$Tier-win32-$Arch"
  if (Test-Path $WinAppDir) { Remove-Item -Recurse -Force $WinAppDir }
  $ElectronDist = Join-Path $RepoRoot "node_modules\electron\dist"
  if (-not (Test-Path $ElectronDist)) {
    throw "Electron Windows dist not found at $ElectronDist. Run 'npm install' on Windows $Arch."
  }
  Copy-Item -Recurse $ElectronDist $WinAppDir
  Rename-Item (Join-Path $WinAppDir "electron.exe") "Cocoon.exe"

  $ResDir = Join-Path $WinAppDir "resources"
  # The staged folder is the resources folder: app, plugins, word, runtimes, models, notices.
  Copy-Item -Recurse -Force (Join-Path $StageDir "*") $ResDir

  # Copy bundled Visual C++ Runtime DLLs from resources\bin next to Cocoon.exe when present
  $VcRuntimeDlls = @(
    "vcruntime140.dll",
    "vcruntime140_1.dll",
    "msvcp140.dll",
    "concrt140.dll",
    "vcomp140.dll"
  )
  $ResBinDir = Join-Path $ResDir "bin"
  foreach ($dll in $VcRuntimeDlls) {
    $DllSrc = Join-Path $ResBinDir $dll
    if (Test-Path $DllSrc) {
      Copy-Item -Force $DllSrc (Join-Path $WinAppDir $dll)
    }
  }

  $SignedStatus = "unsigned"
  if ($env:WINDOWS_SIGN_CERT_THUMBPRINT) {
    Write-Host "==> Signing Cocoon.exe and bundled runtime executables..."
    $ToSign = @(
      (Join-Path $WinAppDir "Cocoon.exe"),
      (Join-Path $ResDir "bin\llama-server.exe")
    )
    $TesseractExe = Join-Path $ResDir "bin\tesseract.exe"
    if (Test-Path $TesseractExe) { $ToSign += $TesseractExe }
    $BundledPythonExe = Join-Path $ResDir "python_env\python.exe"
    if (Test-Path $BundledPythonExe) { $ToSign += $BundledPythonExe }
    signtool sign /sha1 $env:WINDOWS_SIGN_CERT_THUMBPRINT /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 @ToSign
    $SignedStatus = "signed_authenticode"
  } else {
    Write-Host "==> WINDOWS_SIGN_CERT_THUMBPRINT not set; artifact will be unsigned (NOT release-signed)."
  }

  $SetupZip = Join-Path $DistDir "Cocoon-$Tier-win32-$Arch.zip"
  if (Test-Path $SetupZip) { Remove-Item -Force $SetupZip }
  Compress-Archive -Path "$WinAppDir\*" -DestinationPath $SetupZip -CompressionLevel Optimal

  $NsisBin = Get-Command makensis -ErrorAction SilentlyContinue
  $ArtifactPath = $SetupZip
  if ($NsisBin) {
    Write-Host "==> Building NSIS offline installer via electron-builder (--$Arch)..."
    $env:COCOON_TIER = $Tier
    $env:COCOON_STAGE_DIR = $StageDir
    npx electron-builder --win nsis "--$Arch" --prepackaged $WinAppDir --config packages\desktop\electron-builder.nsis.yml
    $FoundExe = Get-ChildItem -Path $DistDir -Filter "Cocoon*setup*.exe" | Select-Object -First 1
    if ($FoundExe) { $ArtifactPath = $FoundExe.FullName }
  }

  $Hash = (Get-FileHash -Algorithm SHA256 $ArtifactPath).Hash.ToLower()
  $Bytes = (Get-Item $ArtifactPath).Length
  $InstalledBytes = (Get-ChildItem -Recurse -File $WinAppDir | Measure-Object -Property Length -Sum).Sum
  "$Hash  $(Split-Path -Leaf $ArtifactPath)" | Set-Content "$ArtifactPath.sha256"

  $Meta = @{
    version         = $AppVersion
    platform        = $Platform
    tier            = $Tier
    llamaCppRelease = "b13171"
    artifact        = (Split-Path -Leaf $ArtifactPath)
    downloadBytes   = $Bytes
    installedBytes  = $InstalledBytes
    sha256          = $Hash
    signingStatus   = $SignedStatus
  } | ConvertTo-Json -Depth 4
  $Meta | Set-Content (Join-Path $DistDir "build-windows-$Arch-$Tier.json")
  Write-Host $Meta
} finally {
  Pop-Location
}
