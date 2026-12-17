@echo off
rem Installs Herdr (app, core, pets) from this folder. Pass -NoPets to skip the pets.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set rc=%errorlevel%
echo.
if not "%rc%"=="0" echo Installation failed (exit %rc%).
pause
exit /b %rc%
