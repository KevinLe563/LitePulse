; Removes what LitePulse has put into the folder of Counter-Strike 2. Steam is a program for
; 32 bits, so what Windows knows about its games could be in either part of the registry.
!macro disconnectCounterStrike bits
  SetRegView ${bits}
  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Steam App 730" "InstallLocation"
  ${if} $0 != ""
    Delete "$0\game\csgo\cfg\gamestate_integration_litepulse.cfg"
  ${endIf}
  SetRegView lastused
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Windows would otherwise go on trying to start LitePulse after it is gone.
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "app.litepulse"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "app.litepulse"
    !insertmacro disconnectCounterStrike 64
    !insertmacro disconnectCounterStrike 32
  ${endIf}
!macroend
