; Restore default physical Windows audio speakers before removing Sonora files
; so uninstalling while routed to CABLE Input never leaves audio muted/stranded.
!macro customUnInstall
  IfFileExists "$INSTDIR\Sonora.exe" 0 +2
    nsExec::ExecToLog '"$INSTDIR\Sonora.exe" --restore-audio'
!macroend
