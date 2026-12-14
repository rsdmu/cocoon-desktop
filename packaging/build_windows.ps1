<#
.SYNOPSIS
  Reproducible Windows (x64 or arm64) offline installer builder for Cocoon.
.DESCRIPTION
  Builds all 7 @cocoon/* workspace packages, stages the pinned llama.cpp b13171 Windows
  CPU runtime (llama-server.exe + DLLs), manifests/models.v1.json, optional Goose v1.63.0,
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

Write-Host "==> Building all 7 Cocoon workspace packages ($Platform, $Tier)..."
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
  $AppRes = Join-Path $ResDir "app"
  New-Item -ItemType Directory -Force -Path $AppRes | Out-Null
  Copy-Item (Join-Path $RepoRoot "packages\desktop\package.json") (Join-Path $AppRes "package.json")
  Copy-Item -Recurse (Join-Path $StageDir "app\packages\desktop\dist") (Join-Path $AppRes "dist")

  # Bundle all 7 @cocoon/* workspace packages into resources\app\node_modules\@cocoon
  $CocoonModulesDir = Join-Path $AppRes "node_modules\@cocoon"
  New-Item -ItemType Directory -Force -Path $CocoonModulesDir | Out-Null
  $WorkspaceMap = @{
    "shared"         = "packages\shared"
    "hardware"       = "packages\hardware"
    "model-manager"  = "packages\model-manager"
    "model-adapters" = "packages\model-adapters"
    "inference"      = "packages\inference"
    "adapter-docx"   = "packages\adapters\docx"
  }
  foreach ($entry in $WorkspaceMap.GetEnumerator()) {
    Copy-Item -Recurse (Join-Path $RepoRoot $entry.Value) (Join-Path $CocoonModulesDir $entry.Key)
  }

  # Copy production third-party node_modules (excluding dev/build tooling)
  $ExcludeNodeMods = @(
    "@cocoon", "electron", "typescript", "vite", "@vitejs", "esbuild", "@esbuild",
    "rollup", "@rollup", "@types", "react", "react-dom", "postcss", "lightningcss",
    "@babel", "scheduler", "csstype", ".bin", ".package-lock.json"
  )
  $RootNodeMods = Join-Path $RepoRoot "node_modules"
  $DstNodeMods = Join-Path $AppRes "node_modules"
  foreach ($item in Get-ChildItem -Path $RootNodeMods) {
    if ($ExcludeNodeMods -contains $item.Name -or $item.Name.StartsWith(".")) {
      continue
    }
    $TargetMod = Join-Path $DstNodeMods $item.Name
    if (-not (Test-Path $TargetMod)) {
      Copy-Item -Recurse $item.FullName $TargetMod
    }
  }

  $StageItems = @(
    "bin",
    "lib",
    "python_env",
    "manifests",
    "models",
    "tessdata",
    "python_runtime",
    "examples",
    "LICENSE",
    "NOTICE",
    "MANIFESTS.json",
    "bundle-manifest.json"
  )
  foreach ($item in $StageItems) {
    $SrcPath = Join-Path $StageDir $item
    if (Test-Path $SrcPath) {
      Copy-Item -Recurse $SrcPath (Join-Path $ResDir $item)
    }
  }
  $SbomPath = Join-Path $StageDir "sbom.cdx.json"
  if (Test-Path $SbomPath) {
    Copy-Item $SbomPath (Join-Path $ResDir "sbom.cdx.json")
  }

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
    $GooseExe = Join-Path $ResDir "bin\goose.exe"
    if (Test-Path $GooseExe) { $ToSign += $GooseExe }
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
