# Installs these mods into Herdr's app home. An open Herdr picks them up at once.
#   .\install.ps1              every mod
#   .\install.ps1 md-viewer    only the named ones
param([string[]]$Name)
$ErrorActionPreference = "Stop"

# Where herdr-app looks for its home (herdr-app/src/mods.rs).
$appHome = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME }
    elseif ($env:XDG_CONFIG_HOME) { Join-Path $env:XDG_CONFIG_HOME "herdr-app" }
    else { Join-Path $env:USERPROFILE ".config\herdr-app" }

$source = Join-Path $PSScriptRoot "mods"
if (-not $Name) { $Name = (Get-ChildItem -LiteralPath $source -Directory).Name }
$app = Get-Command herdr-app -ErrorAction SilentlyContinue
foreach ($mod in $Name) {
    $from = Join-Path $source $mod
    if (-not (Test-Path -LiteralPath (Join-Path $from "mod.json"))) { throw "No mod named $mod." }
    if ($app) {
        & $app.Source check $from
        if ($LASTEXITCODE) { throw "$mod does not load in this Herdr; nothing of it was installed." }
    }
    $to = Join-Path $appHome "mods\$mod"
    New-Item -ItemType Directory -Force $to | Out-Null
    Get-ChildItem -LiteralPath $from -File | Copy-Item -Destination $to -Force
    if ($mod -eq "automations") {
        $skill = Join-Path $to "SKILL.md"
        $text = [IO.File]::ReadAllText($skill).Replace("{{CLI}}", ((Join-Path $to "cli.cjs") -replace "\\", "/"))
        [IO.File]::WriteAllText($skill, $text)
    }
    Write-Host "Installed $mod -> $to" -ForegroundColor Green
}

# Agents learn from this skill how to manage automations. Not from a test home.
if ($Name -contains "automations" -and $appHome -eq (Join-Path $env:USERPROFILE ".config\herdr-app")) {
    foreach ($agentHome in ".claude", ".codex") {
        $agentHome = Join-Path $env:USERPROFILE $agentHome
        if (-not (Test-Path -LiteralPath $agentHome)) { continue }
        $to = Join-Path $agentHome "skills\herdr-automations"
        New-Item -ItemType Directory -Force $to | Out-Null
        Copy-Item -LiteralPath (Join-Path $appHome "mods\automations\SKILL.md") -Destination $to -Force
        Write-Host "Installed the herdr-automations skill -> $to" -ForegroundColor Green
    }
}

# The Files panel that opens the viewers, and the layouts' connections to the mods.
$needed = "md-viewer", "html-viewer", "automations" | Where-Object { -not (Test-Path -LiteralPath (Join-Path $appHome "mods\$_\main.js")) }
if ($needed) {
    Write-Host "Left the Files panel and layouts alone: they need $($needed -join ', ') too." -ForegroundColor Yellow
} elseif (-not (Test-Path -LiteralPath (Join-Path $appHome "mods\files\main.js")) -or -not (Test-Path -LiteralPath (Join-Path $appHome "layouts"))) {
    # Herdr writes its own panels and layouts into its home on start.
    Write-Host "Left the Files panel and layouts alone: open Herdr once, then run this again." -ForegroundColor Yellow
} elseif (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Left the Files panel and layouts alone: that needs Node.js (node on PATH)." -ForegroundColor Yellow
} else {
    & node (Join-Path $PSScriptRoot "setup-layout.js") $appHome
    if ($LASTEXITCODE) { throw "Connecting the Files panel and layouts failed." }
}
Write-Host "Open them from the command palette (Ctrl+Shift+P)."
