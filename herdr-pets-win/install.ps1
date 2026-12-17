param(
    [switch]$SkipMod,
    [switch]$SkipLayout,
    [switch]$Launch,
    [switch]$Demo
)

$ErrorActionPreference = "Stop"

# 1. Build executable
& (Join-Path $PSScriptRoot "build.ps1")

$srcExe = Join-Path $PSScriptRoot "dist\HerdrPets.exe"
$installDir = Join-Path $env:LOCALAPPDATA "Programs\herdr-pets"
$destExe = Join-Path $installDir "HerdrPets.exe"

# Stop running instance before overwriting
Get-Process -Name "HerdrPets" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 250

New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Copy-Item -Force $srcExe $destExe

$srcAssets = Join-Path $PSScriptRoot "assets"
$destAssets = Join-Path $installDir "assets"
if (Test-Path $srcAssets) {
    if (Test-Path $destAssets) { Remove-Item -Recurse -Force $destAssets }
    Copy-Item -Recurse -Force $srcAssets $destAssets
}
Write-Host "Installed overlay binary + assets: $destExe" -ForegroundColor Green

# 2. Install companion Herdr App mod + exported 64x64 pet icons + shared settings
if (-not $SkipMod) {
    $herdrHome = Join-Path $env:USERPROFILE ".config\herdr-app"
    $modDest = Join-Path $herdrHome "mods\herdr-pets"
    $iconsDest = Join-Path $modDest "icons"
    New-Item -ItemType Directory -Force -Path $modDest, $iconsDest | Out-Null

    Copy-Item -Force (Join-Path $PSScriptRoot "herdr-app-mod\mod.json") (Join-Path $modDest "mod.json")
    Copy-Item -Force (Join-Path $PSScriptRoot "herdr-app-mod\pet-sync.js") (Join-Path $modDest "pet-sync.js")
    Copy-Item -Force (Join-Path $PSScriptRoot "herdr-app-mod\main.js") (Join-Path $modDest "main.js")

    # Export crisp 64x64 PNG icons for all 8 characters (clean stale icons first)
    if (Test-Path $iconsDest) { Remove-Item -Recurse -Force $iconsDest }
    New-Item -ItemType Directory -Force -Path $iconsDest | Out-Null
    $exp = Start-Process -FilePath $destExe -ArgumentList @("--export-icons", $iconsDest) -Wait -PassThru
    if ($exp.ExitCode -ne 0) {
        throw "Failed to export pet icons (exit $($exp.ExitCode))"
    }

    # Migrate legacy settings.json into shared mod folder if needed
    $sharedSettings = Join-Path $modDest "settings.json"
    $legacySettings = Join-Path $env:APPDATA "herdr-pets\settings.json"
    if (-not (Test-Path $sharedSettings) -and (Test-Path $legacySettings)) {
        Copy-Item -Force $legacySettings $sharedSettings
    }

    Write-Host "Installed Herdr App Pets Settings mod + 8 pet icons: $modDest" -ForegroundColor Green

    # 3. Install pet-synced personal layout ('Herdr (Pets)')
    if (-not $SkipLayout -and (Test-Path (Join-Path $herdrHome "layouts\main.json"))) {
        node (Join-Path $PSScriptRoot "scripts\install-herdr-layout.js") $herdrHome (Join-Path $PSScriptRoot "herdr-app-mod")
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to install herdr-pets layout"
        }
        Write-Host "Installed 'Herdr (Pets)' layout with live agent icon sync + footer Pets button!" -ForegroundColor Cyan
    }
}

# 4. Optional immediate launch
if ($Launch -or $Demo) {
    if ($Demo) {
        Start-Process -FilePath $destExe -ArgumentList "--demo"
        Write-Host "Launched HerdrPets.exe in Demo Mode!" -ForegroundColor Green
    } else {
        Start-Process -FilePath $destExe
        Write-Host "Launched HerdrPets.exe!" -ForegroundColor Green
    }
}
