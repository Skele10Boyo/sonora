@echo off
setlocal disabledelayedexpansion
title Sonora v8.4.0 - Build Windows 11 Desktop Installer
set "NO_PAUSE=0"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"

echo.
echo  ==============================================================
echo    Sonora v8.4.0 - Windows 11 Desktop Suite Builder
echo    NSIS Setup Installer and Portable Executable
echo  ==============================================================
echo.

set "ROOT_DIR=%~dp0"
pushd "%ROOT_DIR%"
if not "%ERRORLEVEL%"=="0" goto :pushd_failed

if exist "node_modules\electron-builder" goto :skip_install
echo  [1/4] Installing desktop build dependencies...
call npm install --no-package-lock
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed
goto :run_build

:skip_install
echo  [1/4] Dependencies already present in node_modules\electron-builder.

:run_build
echo  [2/4] Building Sonora bundles...
call npm run build
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

echo  [3/4] Generating multi-resolution Windows 11 icon asset...
node scripts\generate-desktop-assets.mjs
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

echo  [4/4] Packaging NSIS Setup and Portable x64 executables...
call npx electron-builder --win nsis portable --x64 --publish never
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

echo.
echo  Build completed successfully. Artifacts ready:
echo    dist\Sonora-Setup-8.4.0-x64.exe
echo    dist\Sonora-Portable-8.4.0-x64.exe
popd
set "RC=0"
goto :done

:pushd_failed
set "RC=1"
echo  ERROR: Could not switch working directory to %ROOT_DIR%
goto :done

:failed
echo.
echo  ERROR: Build step failed [exit code %RC%].
popd
goto :done

:done
echo.
if "%NO_PAUSE%"=="1" goto :finish
pause

:finish
exit /b %RC%
