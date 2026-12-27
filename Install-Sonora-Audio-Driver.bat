@echo off
setlocal disabledelayedexpansion
title Sonora - Windows Virtual Audio Driver Installer
echo.
echo  ==============================================================
echo    Sonora - Windows Virtual Audio Driver Installer
echo    Auto-Downloads ^& Verifies Signed Virtual Audio Loopback
echo  ==============================================================
echo.

set "INSTALL_PS1=%~dp0app\audio-router\install-virtual-driver.ps1"
if not exist "%INSTALL_PS1%" set "INSTALL_PS1=%~dp0audio-router\install-virtual-driver.ps1"

if not exist "%INSTALL_PS1%" goto :missing_ps1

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
echo  Driver setup finished. You can now enable Live Chrome / Windows DSP Bridge
echo  inside Sonora's Audio Input Hub. If Windows just added the driver for the
echo  first time and the device does not appear yet, reboot Windows once.
goto :done

:failure
echo  Driver setup reported an issue [exit code %RC%].
echo  You can also install manually from: https://vb-audio.com/Cable/
goto :done

:missing_ps1
echo  ERROR: Could not find install-virtual-driver.ps1 next to this launcher.
echo.
pause
exit /b 1

:done
echo.
pause
exit /b %RC%
