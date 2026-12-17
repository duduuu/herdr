param(
    [string]$OutDir = (Join-Path $PSScriptRoot "dist")
)

$ErrorActionPreference = "Stop"

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "Built-in .NET Framework C# compiler not found at $csc"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$outExe = Join-Path $OutDir "HerdrPets.exe"

$sources = @(
    (Join-Path $PSScriptRoot "src\NativeMethods.cs"),
    (Join-Path $PSScriptRoot "src\Settings.cs"),
    (Join-Path $PSScriptRoot "src\Sprites.cs"),
    (Join-Path $PSScriptRoot "src\HerdrClient.cs"),
    (Join-Path $PSScriptRoot "src\PetSimulation.cs"),
    (Join-Path $PSScriptRoot "src\OverlayWindow.cs"),
    (Join-Path $PSScriptRoot "src\SettingsForm.cs"),
    (Join-Path $PSScriptRoot "src\Program.cs")
)

Write-Host "Compiling HerdrPets.exe with built-in Windows C# compiler..." -ForegroundColor Cyan

& $csc `
    /nologo `
    /target:winexe `
    /optimize+ `
    /platform:anycpu `
    /out:$outExe `
    /reference:System.dll `
    /reference:System.Drawing.dll `
    /reference:System.Windows.Forms.dll `
    /reference:System.Web.Extensions.dll `
    @sources

if ($LASTEXITCODE -ne 0) {
    throw "Compilation failed with exit code $LASTEXITCODE"
}

Write-Host "Build succeeded: $outExe" -ForegroundColor Green
