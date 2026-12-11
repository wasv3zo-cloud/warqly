; Waraqa installer. Build: makensis -DVERSION=x.y.z -DSRC=<app folder> waraqa.nsi
; Per-user install (no admin prompt); same keys as earlier releases so it upgrades in place.
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"

Name "ورقة - Waraqa"
OutFile "Waraqa-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Waraqa"
InstallDirRegKey HKCU "Software\Waraqa" "InstallDir"
RequestExecutionLevel user

!define MUI_ICON "${SRC}\icon.ico"
!define MUI_UNICON "${SRC}\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Waraqa.exe"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Arabic"

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Waraqa"
; Right-click menus (per user, no admin): "ورقة" on PDF/Word/PowerPoint/Excel files and "فتح ورقة"
; on the desktop, both opening the quick menu at the pointer.
!define FILEMENU "Software\Classes\SystemFileAssociations"
!define DESKMENU "Software\Classes\Directory\Background\shell\Waraqa"
; On files, the quick menu shows only the services that fit the selected files.
!macro FILEVERB EXT
  DeleteRegKey HKCU "${FILEMENU}\${EXT}\shell\Waraqa"  ; also drops the 1.5.x submenu
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Waraqa" "MUIVerb" "ورقة"
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Waraqa" "Icon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Waraqa" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Waraqa\command" "" '"$INSTDIR\Waraqa.exe" --quick menu "%1"'
!macroend

; Removes an earlier copy's program files. Only touches a folder that holds Waraqa.exe, and only
; what the app ships; settings and files live in %APPDATA%\Waraqa and are kept.
!macro CLEAN DIR
  StrCpy $R0 "${DIR}"
  Call CleanDir
!macroend
Function CleanDir
  IfFileExists "$R0\Waraqa.exe" 0 +9
    RMDir /r "$R0\resources"
    RMDir /r "$R0\locales"
    Delete "$R0\*.exe"
    Delete "$R0\*.dll"
    Delete "$R0\*.pak"
    Delete "$R0\*.bin"
    Delete "$R0\*.dat"
    Delete "$R0\*.json"
FunctionEnd

Section "Install"
  nsExec::Exec 'taskkill /IM Waraqa.exe /F'
  Sleep 1500
  ; Remove every earlier version before installing: our own key, then any other uninstall
  ; entry named Waraqa/ورقة (e.g. the 1.1.0 electron-builder install), with its shortcuts.
  ReadRegStr $0 HKCU "Software\Waraqa" "InstallDir"
  StrCmp $0 "" +3
  !insertmacro CLEAN "$0"
  StrCpy $1 0
  loop:
    EnumRegKey $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall" $1
    StrCmp $2 "" done
    IntOp $1 $1 + 1
    StrCmp $2 "Waraqa" loop
    ReadRegStr $3 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$2" "DisplayName"
    StrCpy $4 $3 6
    StrCmp $4 "Waraqa" old
    StrCpy $4 $3 4
    StrCmp $4 "ورقة" old loop
  old:
    ReadRegStr $3 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$2" "InstallLocation"
    StrCmp $3 "" +3
    !insertmacro CLEAN "$3"
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$2"
    IntOp $1 $1 - 1
    Goto loop
  done:
  Delete "$DESKTOP\Waraqa.lnk"
  Delete "$SMPROGRAMS\Waraqa.lnk"
  !insertmacro CLEAN "$INSTDIR"
  Delete "$INSTDIR\Uninstall.exe"
  Delete "$INSTDIR\icon.ico"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\ورقة.lnk" "$INSTDIR\Waraqa.exe" "" "$INSTDIR\icon.ico"
  CreateDirectory "$SMPROGRAMS\Waraqa"
  CreateShortcut "$SMPROGRAMS\Waraqa\ورقة.lnk" "$INSTDIR\Waraqa.exe" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Waraqa" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "ورقة - Waraqa"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST}" "Publisher" "Turki Al-Mutairi"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
  !insertmacro FILEVERB .pdf
  !insertmacro FILEVERB .doc
  !insertmacro FILEVERB .docx
  !insertmacro FILEVERB .ppt
  !insertmacro FILEVERB .pptx
  !insertmacro FILEVERB .xls
  !insertmacro FILEVERB .xlsx
  WriteRegStr HKCU "${DESKMENU}" "MUIVerb" "فتح ورقة"
  WriteRegStr HKCU "${DESKMENU}" "Icon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${DESKMENU}\command" "" '"$INSTDIR\Waraqa.exe" --radial'

SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Waraqa.exe /F'
  Sleep 1000
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\ورقة.lnk"
  RMDir /r "$SMPROGRAMS\Waraqa"
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegKey HKCU "Software\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\.pdf\shell\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\.doc\shell\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\.docx\shell\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\.ppt\shell\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\.pptx\shell\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\.xls\shell\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\.xlsx\shell\Waraqa"
  DeleteRegKey HKCU "${DESKMENU}"
SectionEnd
