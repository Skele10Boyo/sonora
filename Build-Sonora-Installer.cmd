@echo off
setlocal disabledelayedexpansion
title Sonora v9.2.0 - Build Windows 11 Desktop Installer
set "FAST_MODE=0"
set "REINSTALL=0"
set "NO_PAUSE=0"

:parse_args
if "%~1"=="" goto :args_done
if /i "%~1"=="--fast" set "FAST_MODE=1"
if /i "%~1"=="--reinstall" set "REINSTALL=1"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"
shift
goto :parse_args

:args_done
echo.
echo  ==============================================================
echo    Sonora v9.2.0 - Windows 11 Desktop Suite Builder
if "%FAST_MODE%"=="1" echo    Fast Unpacked Windows x64 Build Mode
if not "%FAST_MODE%"=="1" echo    Single-Pass NSIS Setup Installer and Unpacked x64 Build
echo  ==============================================================
echo.

set "ROOT_DIR=%~dp0"
pushd "%ROOT_DIR%"
if not "%ERRORLEVEL%"=="0" goto :pushd_failed

if "%REINSTALL%"=="1" goto :do_install
if not exist "node_modules\electron\dist\electron.exe" goto :do_install
if not exist "node_modules\.bin\electron-builder.cmd" goto :do_install
echo  [1/4] Dependencies already installed -- skipping npm install.
echo        Pass --reinstall to force a fresh dependency install.
goto :run_assets

:do_install
echo  [1/4] Installing desktop build dependencies...
call npm.cmd install --no-audit --no-fund --no-package-lock
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

:run_assets
echo  [2/4] Generating multi-resolution Windows 11 icon asset...
node scripts/generate-desktop-assets.mjs
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

echo  [3/4] Building Sonora bundles...
call npm.cmd run build
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

if "%FAST_MODE%"=="1" goto :package_fast

echo  [4/4] Compressing Sonora-Setup-9.2.0-x64.exe ^(~10-20s, please wait^).
call npx.cmd electron-builder --win nsis --x64 --publish never
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

if not exist "dist\Sonora-Setup-9.2.0-x64.exe" goto :missing_setup
if not exist "dist\win-unpacked\Sonora.exe" goto :missing_unpacked

echo.
echo  Build completed successfully. Artifacts ready:
call :print_file_size "dist\Sonora-Setup-9.2.0-x64.exe"
call :print_file_size "dist\win-unpacked\Sonora.exe"
if "%NO_PAUSE%"=="1" goto :finish_ok
echo.
echo  Launching dist\win-unpacked\Sonora.exe...
start "" "dist\win-unpacked\Sonora.exe"
goto :finish_ok

:package_fast
echo  [4/4] Packaging unpacked Windows x64 executable in fast mode...
call npx.cmd electron-builder --win dir --x64 --publish never
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed

if not exist "dist\win-unpacked\Sonora.exe" goto :missing_unpacked

echo.
echo  Fast build completed successfully. Artifact ready:
call :print_file_size "dist\win-unpacked\Sonora.exe"
if "%NO_PAUSE%"=="1" goto :finish_ok
echo.
echo  Launching dist\win-unpacked\Sonora.exe...
start "" "dist\win-unpacked\Sonora.exe"
goto :finish_ok

:print_file_size
set "TARGET_PATH=%~f1"
set "TARGET_BYTES=%~z1"
if "%TARGET_BYTES%"=="" exit /b 0
set /a "TARGET_KIB=%TARGET_BYTES% / 1024"
set /a "TARGET_MIB=%TARGET_KIB% / 1024"
set /a "TARGET_DEC=((%TARGET_KIB% %% 1024) * 10) / 1024"
echo    %TARGET_PATH% [%TARGET_MIB%.%TARGET_DEC% MiB, %TARGET_BYTES% bytes]
exit /b 0

:finish_ok
popd
set "RC=0"
goto :done

:pushd_failed
set "RC=1"
echo  ERROR: Could not switch working directory to %ROOT_DIR%
goto :done

:missing_setup
set "RC=1"
echo.
echo  ERROR: Expected installer not found: dist\Sonora-Setup-9.2.0-x64.exe
popd
goto :done

:missing_unpacked
set "RC=1"
echo.
echo  ERROR: Expected executable not found: dist\win-unpacked\Sonora.exe
popd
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
