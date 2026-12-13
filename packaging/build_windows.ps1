<#
.SYNOPSIS
  Reproducible Windows x64 offline installer builder for Cocoon.
.DESCRIPTION
  Builds all workspace packages, stages the pinned Goose v1.63.0 Windows x64 binary,
  bundled Qwen3.5 GGUF tier model, tessdata_fast EN/FR OCR assets, Python/Node adapters,
  and assembles a complete offline NSIS installer (Cocoon-<tier>-win32-x64-setup.exe).
  Requires Windows 11 x64 host; signs via Azure Trusted Signing / signtool when configured.
#>
param(
  [ValidateSet("small", "medium", "large")]
  [string]$Tier = "small",
  [string]$DataRoot = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
if ([string]::IsNullOrWhiteSpace($DataRoot)) {
  $DataRoot = Resolve-Path (Join-Path $RepoRoot "..\data")
}
$StageDir = Join-Path $RepoRoot "packaging\staging\windows-x64-$Tier"
$DistDir = Join-Path $RepoRoot "packaging\dist"
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

Write-Host "==> Building Cocoon workspace packages..."
Push-Location $RepoRoot
try {
  npm run build
  python packaging\generate_notices.py
  python packaging\stage_bundle.py `
    --platform windows-x64 `
    --tier $Tier `
    --data-root $DataRoot `
    --out $StageDir

  Write-Host "==> Assembling Windows x64 portable directory..."
  $WinAppDir = Join-Path $DistDir "Cocoon-$Tier-win32-x64"
  if (Test-Path $WinAppDir) { Remove-Item -Recurse -Force $WinAppDir }
  $ElectronDist = Join-Path $RepoRoot "node_modules\electron\dist"
  if (-not (Test-Path $ElectronDist)) {
    throw "Electron Windows dist not found at $ElectronDist. Run 'npm install' on Windows x64."
  }
  Copy-Item -Recurse $ElectronDist $WinAppDir
  Rename-Item (Join-Path $WinAppDir "electron.exe") "Cocoon.exe"

  $ResDir = Join-Path $WinAppDir "resources"
  $AppRes = Join-Path $ResDir "app"
  New-Item -ItemType Directory -Force -Path $AppRes | Out-Null
  Copy-Item (Join-Path $RepoRoot "packages\desktop\package.json") (Join-Path $AppRes "package.json")
  Copy-Item -Recurse (Join-Path $StageDir "app\packages\desktop\dist") (Join-Path $AppRes "dist")
  foreach ($item in @("bin", "models", "tessdata", "python_runtime", "examples", "LICENSE", "NOTICE", "MANIFESTS.json", "bundle-manifest.json")) {
    Copy-Item -Recurse (Join-Path $StageDir $item) (Join-Path $ResDir $item)
  }

  $SignedStatus = "unsigned"
  if ($env:WINDOWS_SIGN_CERT_THUMBPRINT) {
    Write-Host "==> Signing Cocoon.exe and bundled goose.exe..."
    signtool sign /sha1 $env:WINDOWS_SIGN_CERT_THUMBPRINT /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 `
      (Join-Path $WinAppDir "Cocoon.exe") (Join-Path $ResDir "bin\goose.exe")
    $SignedStatus = "signed_authenticode"
  } else {
    Write-Host "==> WINDOWS_SIGN_CERT_THUMBPRINT not set; artifact will be unsigned (NOT release-signed)."
  }

  $SetupZip = Join-Path $DistDir "Cocoon-$Tier-win32-x64.zip"
  if (Test-Path $SetupZip) { Remove-Item -Force $SetupZip }
  Compress-Archive -Path "$WinAppDir\*" -DestinationPath $SetupZip -CompressionLevel Optimal

  $NsisBin = Get-Command makensis -ErrorAction SilentlyContinue
  $ArtifactPath = $SetupZip
  if ($NsisBin) {
    Write-Host "==> Building NSIS offline installer via electron-builder..."
    npx electron-builder --win nsis --x64 --prepackaged $WinAppDir --config packages\desktop\electron-builder.nsis.yml
    $FoundExe = Get-ChildItem -Path $DistDir -Filter "Cocoon*setup*.exe" | Select-Object -First 1
    if ($FoundExe) { $ArtifactPath = $FoundExe.FullName }
  }

  $Hash = (Get-FileHash -Algorithm SHA256 $ArtifactPath).Hash.ToLower()
  $Bytes = (Get-Item $ArtifactPath).Length
  $InstalledBytes = (Get-ChildItem -Recurse -File $WinAppDir | Measure-Object -Property Length -Sum).Sum
  "$Hash  $(Split-Path -Leaf $ArtifactPath)" | Set-Content "$ArtifactPath.sha256"

  $Meta = @{
    platform       = "windows-x64"
    tier           = $Tier
    artifact       = (Split-Path -Leaf $ArtifactPath)
    downloadBytes  = $Bytes
    installedBytes = $InstalledBytes
    sha256         = $Hash
    signingStatus  = $SignedStatus
  } | ConvertTo-Json -Depth 4
  $Meta | Set-Content (Join-Path $DistDir "build-windows-$Tier.json")
  Write-Host $Meta
} finally {
  Pop-Location
}
