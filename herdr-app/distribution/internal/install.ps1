# Installs the internal Herdr build from this folder for the current user,
# without network access and without admin rights:
#
#   herdr-core -> %LOCALAPPDATA%\Programs\herdr-core  (running terminals keep running)
#   herdr-app  -> %LOCALAPPDATA%\Programs\herdr-app   (Start menu: Herdr)
#   Herdr Pets -> %LOCALAPPDATA%\Programs\herdr-pets  (+ its Herdr mod)
#   Herdr mods -> the app home: Markdown and HTML viewers, automations
#
# Run install.cmd, or: powershell -ExecutionPolicy Bypass -File install.ps1 [-NoPets] [-NoMods]
param([switch]$NoPets, [switch]$NoMods)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$here = $PSScriptRoot
if ($env:OS -ne "Windows_NT") { throw "This installer requires Windows." }
$arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
if ($arch -ne "AMD64") { throw "This build is for x64 Windows only." }

# A zip saved from a browser or messenger marks every file it holds as
# downloaded; installed copies would keep the mark and prompt on each start.
Get-ChildItem -LiteralPath $here -Recurse -File | Unblock-File

# The raw user PATH, so %VARIABLES% in it stay unexpanded and keep their type.
function Add-UserPath($dir) {
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $true)
    try {
        $raw = [string]$key.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $listed = $raw -split ";" | Where-Object { $_.Trim().TrimEnd("\") -ieq $dir.TrimEnd("\") }
        if (-not $listed) {
            $kind = if ($key.GetValueNames() -contains "Path") { $key.GetValueKind("Path") } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
            $key.SetValue("Path", $(if ($raw) { "$($raw.TrimEnd(';'));$dir" } else { $dir }), $kind)
            # Setting any user variable tells running programs the environment changed.
            [Environment]::SetEnvironmentVariable("HERDR_INSTALLING", "1", "User")
            [Environment]::SetEnvironmentVariable("HERDR_INSTALLING", $null, "User")
        }
    } finally {
        $key.Close()
    }
}

function Find-Running($name, $exe) {
    @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path -ieq $exe })
}

# 1. herdr-core. Its own installer swaps an installed hc the planned way
# (hc update --from), and removes the zip and itself afterwards, so it runs
# from a scratch copy.
Write-Host "Installing herdr-core..." -ForegroundColor Cyan
$tmp = Join-Path ([IO.Path]::GetTempPath()) "herdr-internal-$PID"
New-Item -ItemType Directory -Force $tmp | Out-Null
try {
    Copy-Item -LiteralPath "$here\core\herdr-core.zip" "$tmp\hc.zip"
    Copy-Item -LiteralPath "$here\core\install-core.ps1" "$tmp\install.ps1"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tmp\install.ps1" "$tmp\hc.zip"
    if ($LASTEXITCODE) { throw "herdr-core install failed (exit $LASTEXITCODE)." }
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

# 2. herdr-app. The folder is swapped by rename, which a running app survives;
# the new build takes over when Herdr is reopened.
Write-Host "Installing herdr-app..." -ForegroundColor Cyan
. "$here\app\install-app-files.ps1"
$appDir = Join-Path $env:LOCALAPPDATA "Programs\herdr-app"
$appExe = Join-Path $appDir "herdr-app.exe"
$appWasRunning = (Find-Running "herdr-app" $appExe).Count -gt 0
New-Item -ItemType Directory -Force (Split-Path $appDir) | Out-Null
Install-HerdrAppFiles "$here\app\herdr-app.exe" "$here\app\herdr-app.svg" $appDir
Copy-Item -LiteralPath "$here\app\LICENSE", "$here\app\THIRD-PARTY-NOTICES" $appDir
$menu = Join-Path ([Environment]::GetFolderPath("Programs")) "Herdr.lnk"
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($menu)
$link.TargetPath = $appExe
$link.WorkingDirectory = $env:USERPROFILE
$link.Description = "Terminals and coding agents that keep running"
$link.Save()
Add-UserPath $appDir
Write-Host "herdr-app installed into $appDir."

# 3. Herdr Pets: the overlay, and its mod in Herdr's app home. The mod
# folder is updated in place: it also holds the pets' settings.json.
if (-not $NoPets) {
    Write-Host "Installing Herdr Pets..." -ForegroundColor Cyan
    $petsDir = Join-Path $env:LOCALAPPDATA "Programs\herdr-pets"
    $petsExe = Join-Path $petsDir "HerdrPets.exe"
    $running = Find-Running "HerdrPets" $petsExe
    foreach ($p in $running) { Stop-Process -Id $p.Id -Force; $p.WaitForExit(5000) | Out-Null }
    New-Item -ItemType Directory -Force $petsDir | Out-Null
    Copy-Item -LiteralPath "$here\pets\HerdrPets.exe" $petsExe -Force
    if (Test-Path -LiteralPath "$petsDir\assets") { Remove-Item -Recurse -Force -LiteralPath "$petsDir\assets" }
    Copy-Item -Recurse -LiteralPath "$here\pets\assets" "$petsDir\assets"

    # Where herdr-app looks for its home (src/mods.rs).
    $appHome = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME }
        elseif ($env:XDG_CONFIG_HOME) { Join-Path $env:XDG_CONFIG_HOME "herdr-app" }
        else { Join-Path $env:USERPROFILE ".config\herdr-app" }
    $modDir = Join-Path $appHome "mods\herdr-pets"
    New-Item -ItemType Directory -Force $modDir | Out-Null
    Copy-Item -Recurse -Force -Path "$here\pets\mod\*" -Destination $modDir

    # The mod's character icons come from the overlay's own sprites.
    $icons = Join-Path $modDir "icons"
    if (Test-Path -LiteralPath $icons) { Remove-Item -Recurse -Force -LiteralPath $icons }
    New-Item -ItemType Directory -Force $icons | Out-Null
    $export = Start-Process -FilePath $petsExe -ArgumentList @("--export-icons", "`"$icons`"") -Wait -PassThru
    if ($export.ExitCode -ne 0) { throw "Exporting the pet icons failed (exit $($export.ExitCode))." }

    # Settings from pets versions that kept them in %APPDATA%.
    $legacy = Join-Path $env:APPDATA "herdr-pets\settings.json"
    if (-not (Test-Path -LiteralPath "$modDir\settings.json") -and (Test-Path -LiteralPath $legacy)) {
        Copy-Item -LiteralPath $legacy "$modDir\settings.json"
    }

    # The 'Herdr (Pets)' layout is built from the shipped one, which Herdr
    # writes into its home on start, by a Node.js script.
    if (-not (Test-Path -LiteralPath (Join-Path $appHome "layouts\main.json"))) {
        Write-Host "Skipped the 'Herdr (Pets)' layout: open Herdr once, then run install.cmd again." -ForegroundColor Yellow
    } elseif (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Write-Host "Skipped the 'Herdr (Pets)' layout: it needs Node.js (node on PATH)." -ForegroundColor Yellow
    } else {
        & node "$here\pets\install-herdr-layout.js" $appHome "$here\pets\mod"
        if ($LASTEXITCODE) { throw "Installing the 'Herdr (Pets)' layout failed (exit $LASTEXITCODE)." }
    }

    if ($running.Count -gt 0) { Start-Process -FilePath $petsExe }
    Write-Host "Herdr Pets installed into $petsDir (mod: $modDir)."
}

# 4. Herdr mods. After the pets, whose installer writes their layout anew.
if (-not $NoMods) {
    Write-Host "Installing Herdr mods..." -ForegroundColor Cyan
    $env:PATH = "$appDir;$env:PATH"  # they are checked against the Herdr installed above
    & "$here\mods\install.ps1"
}

Write-Host ""
Write-Host "Done." -ForegroundColor Green
if ($appWasRunning) {
    Write-Host "Herdr was running: quit and reopen it to use the new version." -ForegroundColor Yellow
} else {
    Write-Host "Open Herdr from the Start menu, or run: herdr-app"
}
if (-not $NoPets) { Write-Host "Start the pets with: $petsExe" }
