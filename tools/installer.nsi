!include "MUI2.nsh"

Name "Sonora Native"
!ifndef OUT_FILE
  !define OUT_FILE "Sonora-Native-Setup-x64.exe"
!endif
!ifndef APP_DIR
  !define APP_DIR "..\dist\windows"
!endif

OutFile "${OUT_FILE}"
InstallDir "$PROGRAMFILES64\Sonora Native"
RequestExecutionLevel admin
SetCompressor /SOLID lzma

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "Sonora Native" SecMain
  SetOutPath "$INSTDIR"
  File "${APP_DIR}\sonora.exe"
  SetOutPath "$INSTDIR\assets"
  File /r "${APP_DIR}\assets\*.*"
  CreateShortcut "$DESKTOP\Sonora Native.lnk" "$INSTDIR\sonora.exe"
  CreateDirectory "$SMPROGRAMS\Sonora Native"
  CreateShortcut "$SMPROGRAMS\Sonora Native\Sonora Native.lnk" "$INSTDIR\sonora.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Sonora Native.lnk"
  RMDir /r "$SMPROGRAMS\Sonora Native"
  RMDir /r "$INSTDIR\assets"
  Delete "$INSTDIR\sonora.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
