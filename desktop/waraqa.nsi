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
!insertmacro MUI_LANGUAGE "English"

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Waraqa"

Section "Install"
  nsExec::Exec 'taskkill /IM Waraqa.exe /F'
  Sleep 1000
  ; Built web files have hashed names: clear the old ones so stale files don't pile up.
  RMDir /r "$INSTDIR\resources\web"
  RMDir /r "$INSTDIR\resources\api\app"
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
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Waraqa.exe /F'
  Sleep 1000
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\ورقة.lnk"
  RMDir /r "$SMPROGRAMS\Waraqa"
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegKey HKCU "Software\Waraqa"
SectionEnd
