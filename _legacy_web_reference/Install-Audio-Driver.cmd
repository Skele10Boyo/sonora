@echo off
setlocal disabledelayedexpansion
title Sonora - Windows Virtual Audio Driver Installer
set "NO_PAUSE=0"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"
if /i "%~1"=="/quiet" set "NO_PAUSE=1"

echo.
echo  ==============================================================
echo    Sonora - Windows Virtual Audio Driver Installer
echo    Auto-Downloads and Verifies Signed Virtual Audio Loopback
echo  ==============================================================
echo.

set "INSTALL_PS1="
if exist "%~dp0app\audio-router\install-virtual-driver.ps1" set "INSTALL_PS1=%~dp0app\audio-router\install-virtual-driver.ps1"
if not defined INSTALL_PS1 if exist "%~dp0resources\app.asar.unpacked\app\audio-router\install-virtual-driver.ps1" set "INSTALL_PS1=%~dp0resources\app.asar.unpacked\app\audio-router\install-virtual-driver.ps1"
if not defined INSTALL_PS1 if exist "%~dp0audio-router\install-virtual-driver.ps1" set "INSTALL_PS1=%~dp0audio-router\install-virtual-driver.ps1"

if not defined INSTALL_PS1 goto :missing_ps1

echo  Checking for a signed Windows virtual audio bridge driver...
echo  If none is installed, this will download and verify the signed
echo  VB-Audio Virtual Cable driver automatically and prompt for UAC.
echo.

%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%INSTALL_PS1%"
set "RC=%ERRORLEVEL%"

echo.
if "%RC%"=="0" goto :success
goto :failure

:success
echo  Driver setup finished. You can now enable Windows System Audio DSP Bridge
echo  inside Sonora Audio Input Hub. If Windows just added the driver for the
echo  first time and the device does not appear yet, reboot Windows once.
goto :done

:failure
echo  Driver setup reported an issue [exit code %RC%].
echo  You can also install manually from: https://vb-audio.com/Cable/
goto :done

:missing_ps1
echo  ERROR: Could not find install-virtual-driver.ps1 relative to this script.
set "RC=1"
goto :done

:done
echo.
if "%NO_PAUSE%"=="1" goto :finish
pause

:finish
exit /b %RC%
