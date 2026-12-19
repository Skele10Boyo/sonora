@echo off
setlocal enabledelayedexpansion
title Sonora v8.4.0 - Upgrade / Portable Installer
echo.
echo  =========================================================
echo    Sonora v8.4.0 - Audio Spectrum Studio
echo    Offline Upgrade ^& Portable Launcher
echo  =========================================================
echo.

set "SRC=%~dp0app"
set "TARGET="

if exist "%~dp0..\Sonora-win32-x64\resources\app" set "TARGET=%~dp0..\Sonora-win32-x64\resources\app"
if exist "%~dp0Sonora-win32-x64\resources\app" set "TARGET=%~dp0Sonora-win32-x64\resources\app"
if exist "%USERPROFILE%\Desktop\Sonora-win32-x64\resources\app" set "TARGET=%USERPROFILE%\Desktop\Sonora-win32-x64\resources\app"
if exist "%USERPROFILE%\Downloads\Sonora-win32-x64\resources\app" set "TARGET=%USERPROFILE%\Downloads\Sonora-win32-x64\resources\app"

if not "%TARGET%"=="" (
  echo  Found existing portable install:
  echo    %TARGET%
  echo.
  echo  Upgrading Sonora to v8.4.0...
  xcopy /E /I /Y /Q "%SRC%\*" "%TARGET%\" >nul
  echo  Checking / installing signed Windows Virtual Audio DSP Bridge driver...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%TARGET%\audio-router\install-virtual-driver.ps1"
  echo  Done! Launching Sonora.exe...
  start "" "%TARGET%\..\..\Sonora.exe"
  exit /b 0
)

echo  No existing Sonora-win32-x64 folder was auto-detected.
echo  Launching standalone HTML Studio in your default browser...
start "" "%~dp0sonora-standalone.html"
echo.
echo  Tip: To upgrade an existing Sonora-win32-x64 folder, extract this pack
echo  next to Sonora-win32-x64 and run Install-Or-Upgrade-Sonora.bat again.
pause
