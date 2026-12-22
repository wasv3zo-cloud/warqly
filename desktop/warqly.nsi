; Warqly installer. Build: makensis -DVERSION=x.y.z -DSRC=<app folder> warqly.nsi
; Per-user install (no admin prompt). The app was called Waraqa / "ورقة" up to 1.6.1: those copies are
; removed, and their settings folder and "start with Windows" choice carry over.
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"

Name "ورقلي - Warqly"
OutFile "Warqly-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Warqly"
InstallDirRegKey HKCU "Software\Warqly" "InstallDir"
RequestExecutionLevel user

!define MUI_ICON "${SRC}\icon.ico"
!define MUI_UNICON "${SRC}\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Warqly.exe"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Arabic"

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Warqly"
; Right-click menus (per user, no admin): "ورقلي" on PDF/Word/PowerPoint/Excel files and "فتح ورقلي"
; on the desktop, both opening the quick menu at the pointer.
!define FILEMENU "Software\Classes\SystemFileAssociations"
!define DESKMENU "Software\Classes\Directory\Background\shell\Warqly"
; On files, the quick menu shows only the services that fit the selected files.
!macro FILEVERB EXT
  DeleteRegKey HKCU "${FILEMENU}\${EXT}\shell\Waraqa"
  DeleteRegKey HKCU "${FILEMENU}\${EXT}\shell\Warqly"
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Warqly" "MUIVerb" "ورقلي"
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Warqly" "Icon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Warqly" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${FILEMENU}\${EXT}\shell\Warqly\command" "" '"$INSTDIR\Warqly.exe" --quick menu "%1"'
!macroend

; Removes a copy's program files, for an update and for the uninstaller. Only touches a folder that holds
; the app's own exe, and there only what the app ships, by name: the user may have picked a folder with
; files of their own in it. Settings live in %APPDATA% and are kept.
!macro CLEANER UN
Function ${UN}CleanDir
  IfFileExists "$R0\Waraqa.exe" clean
  IfFileExists "$R0\Warqly.exe" clean
  Return
  clean:
    RMDir /r "$R0\resources\api"
    RMDir /r "$R0\resources\runtime"
    RMDir /r "$R0\resources\web"
    RMDir /r "$R0\resources\bin"
    RMDir /r "$R0\resources\app.asar.unpacked"
    Delete "$R0\resources\app.asar"
    Delete "$R0\resources\app-update.yml"
    Delete "$R0\resources\elevate.exe"
    RMDir "$R0\resources"  ; this and the next RMDirs: only if nothing of the user's is left inside
    Delete "$R0\locales\*.pak"
    RMDir "$R0\locales"
    Delete "$R0\Waraqa.exe"
    Delete "$R0\Warqly.exe"
    Delete "$R0\Uninstall.exe"
    Delete "$R0\Uninstall Waraqa.exe"
    Delete "$R0\d3dcompiler_47.dll"
    Delete "$R0\dxcompiler.dll"
    Delete "$R0\dxil.dll"
    Delete "$R0\electron_wer.dll"
    Delete "$R0\ffmpeg.dll"
    Delete "$R0\libEGL.dll"
    Delete "$R0\libGLESv2.dll"
    Delete "$R0\vk_swiftshader.dll"
    Delete "$R0\vk_swiftshader_icd.json"
    Delete "$R0\vulkan-1.dll"
    Delete "$R0\chrome_100_percent.pak"
    Delete "$R0\chrome_200_percent.pak"
    Delete "$R0\resources.pak"
    Delete "$R0\icudtl.dat"
    Delete "$R0\snapshot_blob.bin"
    Delete "$R0\v8_context_snapshot.bin"
    Delete "$R0\icon.ico"
    Delete "$R0\version"
    Delete "$R0\LICENSE.txt"
    Delete "$R0\LICENSE.electron.txt"
    Delete "$R0\LICENSES.chromium.html"
    Delete "$R0\LICENSES.third-party.md"
    RMDir "$R0"
FunctionEnd
!macroend
!insertmacro CLEANER ""
!insertmacro CLEANER "un."
!macro CLEAN DIR
  StrCpy $R0 "${DIR}"
  Call CleanDir
!macroend

!macro STOP
  nsExec::Exec 'taskkill /IM Waraqa.exe /F'
  nsExec::Exec 'taskkill /IM Warqly.exe /F'
!macroend
!define RUN "Software\Microsoft\Windows\CurrentVersion\Run"

Section "Install"
  !insertmacro STOP
  Sleep 1500
  ; Remove every earlier version before installing: both names' own keys, then any other uninstall
  ; entry named Waraqa/ورقة (e.g. the 1.1.0 electron-builder install), with its shortcuts.
  ReadRegStr $0 HKCU "Software\Waraqa" "InstallDir"
  StrCmp $0 "" +3
  !insertmacro CLEAN "$0"
  ReadRegStr $0 HKCU "Software\Warqly" "InstallDir"
  StrCmp $0 "" +3
  !insertmacro CLEAN "$0"
  StrCpy $1 0
  loop:
    EnumRegKey $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall" $1
    StrCmp $2 "" done
    IntOp $1 $1 + 1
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
  DeleteRegKey HKCU "Software\Waraqa"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\Waraqa"
  Delete "$DESKTOP\ورقة.lnk"
  Delete "$DESKTOP\Waraqa.lnk"
  Delete "$SMPROGRAMS\Waraqa.lnk"
  RMDir /r "$SMPROGRAMS\Waraqa"
  ; Settings: the folder is only renamed. If both exist, the new name's own settings win.
  IfFileExists "$APPDATA\Warqly\*.*" +3
    IfFileExists "$APPDATA\Waraqa\*.*" 0 +2
      Rename "$APPDATA\Waraqa" "$APPDATA\Warqly"
  ; "Start with Windows", if it was on, now starts the new program.
  ReadRegStr $3 HKCU "${RUN}" "electron.app.Waraqa"
  StrCmp $3 "" +3
    WriteRegStr HKCU "${RUN}" "electron.app.Warqly" '"$INSTDIR\Warqly.exe" --hidden'
    DeleteRegValue HKCU "${RUN}" "electron.app.Waraqa"
  !insertmacro CLEAN "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\ورقلي.lnk" "$INSTDIR\Warqly.exe" "" "$INSTDIR\icon.ico"
  CreateDirectory "$SMPROGRAMS\Warqly"
  CreateShortcut "$SMPROGRAMS\Warqly\ورقلي.lnk" "$INSTDIR\Warqly.exe" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Warqly" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "ورقلي - Warqly"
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
  WriteRegStr HKCU "${DESKMENU}" "MUIVerb" "فتح ورقلي"
  WriteRegStr HKCU "${DESKMENU}" "Icon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${DESKMENU}\command" "" '"$INSTDIR\Warqly.exe" --radial'

SectionEnd

Section "Uninstall"
  !insertmacro STOP
  Sleep 1000
  StrCpy $R0 "$INSTDIR"
  Call un.CleanDir
  RMDir /r "$APPDATA\Warqly\data"  ; working copies of files, if the app was stopped in the middle of a job
  Delete "$DESKTOP\ورقلي.lnk"
  RMDir /r "$SMPROGRAMS\Warqly"
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegValue HKCU "${RUN}" "electron.app.Warqly"
  DeleteRegKey HKCU "Software\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.pdf\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.doc\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.docx\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.ppt\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.pptx\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.xls\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.xlsx\shell\Warqly"
  DeleteRegKey HKCU "${DESKMENU}"
SectionEnd
