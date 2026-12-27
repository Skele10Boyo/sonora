@echo off
setlocal disabledelayedexpansion
title Sonora v8.4.0 - Upgrade / Portable Installer
echo.
echo  =========================================================
echo    Sonora v8.4.0 - Audio Spectrum Studio
echo    Offline Upgrade ^& Portable Launcher
echo  =========================================================
echo.

set "PACK_DIR=%~dp0"
set "SRC=%PACK_DIR%app"
set "TARGET="

if not defined TARGET if exist "%PACK_DIR%..\Sonora-win32-x64\resources\app" set "TARGET=%PACK_DIR%..\Sonora-win32-x64\resources\app"
if not defined TARGET if exist "%PACK_DIR%Sonora-win32-x64\resources\app" set "TARGET=%PACK_DIR%Sonora-win32-x64\resources\app"
if not defined TARGET if exist "%PACK_DIR%..\win-unpacked\resources\app" set "TARGET=%PACK_DIR%..\win-unpacked\resources\app"
if not defined TARGET if exist "%PACK_DIR%win-unpacked\resources\app" set "TARGET=%PACK_DIR%win-unpacked\resources\app"
if not defined TARGET if exist "%USERPROFILE%\Desktop\Sonora-win32-x64\resources\app" set "TARGET=%USERPROFILE%\Desktop\Sonora-win32-x64\resources\app"
if not defined TARGET if exist "%USERPROFILE%\Desktop\win-unpacked\resources\app" set "TARGET=%USERPROFILE%\Desktop\win-unpacked\resources\app"
if not defined TARGET if exist "%USERPROFILE%\Downloads\Sonora-win32-x64\resources\app" set "TARGET=%USERPROFILE%\Downloads\Sonora-win32-x64\resources\app"
if not defined TARGET if exist "%USERPROFILE%\Downloads\win-unpacked\resources\app" set "TARGET=%USERPROFILE%\Downloads\win-unpacked\resources\app"

if not defined TARGET goto :no_target
if not exist "%SRC%\main.js" goto :missing_src

set "PORTABLE_ROOT=%TARGET%\..\.."
echo  Found existing portable install:
echo    %TARGET%
echo.
echo  Upgrading Sonora to v8.4.0...
xcopy /E /I /Y /Q "%SRC%\*" "%TARGET%\" >nul
set "COPY_RC=%ERRORLEVEL%"
if not "%COPY_RC%"=="0" goto :copy_failed

if exist "%PACK_DIR%sonora-standalone.html" copy /Y "%PACK_DIR%sonora-standalone.html" "%PORTABLE_ROOT%\" >nul
if exist "%PACK_DIR%sonora-archive-webgl.js" copy /Y "%PACK_DIR%sonora-archive-webgl.js" "%PORTABLE_ROOT%\" >nul
if exist "%PACK_DIR%sonora-archive-cinema.js" copy /Y "%PACK_DIR%sonora-archive-cinema.js" "%PORTABLE_ROOT%\" >nul
if exist "%PACK_DIR%sonora-archive-canvas.js" copy /Y "%PACK_DIR%sonora-archive-canvas.js" "%PORTABLE_ROOT%\" >nul

set "INSTALL_PS1=%TARGET%\audio-router\install-virtual-driver.ps1"
if not exist "%INSTALL_PS1%" goto :skip_driver

echo  Checking and installing signed Windows Virtual Audio DSP Bridge driver...
%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%INSTALL_PS1%"
set "DRV_RC=%ERRORLEVEL%"
if not "%DRV_RC%"=="0" goto :driver_warn
echo  Virtual audio driver check completed successfully.
goto :launch_app

:driver_warn
echo.
echo  WARNING: Virtual audio driver setup returned exit code %DRV_RC%.
echo  Sonora will still launch, or you can install VB-Audio Virtual Cable
echo  manually from: https://vb-audio.com/Cable/
echo.
pause
goto :launch_app

:skip_driver
echo  Note: install-virtual-driver.ps1 was not found in target audio-router folder.
goto :launch_app

:launch_app
if not exist "%PORTABLE_ROOT%\Sonora.exe" goto :missing_exe
echo  Done. Launching Sonora.exe...
start "" "%PORTABLE_ROOT%\Sonora.exe"
exit /b 0

:missing_exe
echo  Upgrade copied successfully, but Sonora.exe was not found beside resources\app.
pause
exit /b 0

:copy_failed
echo  ERROR: Upgrade copy failed [exit code %COPY_RC%].
echo  Please close Sonora.exe if it is running and run this launcher again.
pause
exit /b %COPY_RC%

:missing_src
echo  ERROR: Source app\main.js was not found at:
echo    %SRC%\main.js
echo  Keep the app folder next to Install-Or-Upgrade-Sonora.bat and retry.
pause
exit /b 1

:no_target
echo  No existing Sonora-win32-x64 or win-unpacked folder was auto-detected.
if not exist "%PACK_DIR%sonora-standalone.html" goto :missing_standalone
echo  Launching standalone HTML Studio in your default browser...
start "" "%PACK_DIR%sonora-standalone.html"
echo.
echo  Tip: To upgrade an existing Sonora-win32-x64 or win-unpacked folder,
echo  extract this pack next to it and run Install-Or-Upgrade-Sonora.bat again.
pause
exit /b 0

:missing_standalone
echo  ERROR: Could not find sonora-standalone.html next to this launcher.
echo  Extract the full pack next to Sonora-win32-x64 or win-unpacked and retry.
pause
exit /b 1
