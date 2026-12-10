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
; Right-click menus (per user, no admin): a "ورقة" submenu on PDF files, "فتح ورقة" on the desktop.
!define PDFMENU "Software\Classes\SystemFileAssociations\.pdf\shell\Waraqa"
!define DESKMENU "Software\Classes\Directory\Background\shell\Waraqa"
!macro QUICK KEY LABEL
  WriteRegStr HKCU "${PDFMENU}\shell\${KEY}" "MUIVerb" "${LABEL}"
  WriteRegStr HKCU "${PDFMENU}\shell\${KEY}\command" "" '"$INSTDIR\Waraqa.exe" --quick ${KEY} "%1"'
!macroend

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
  WriteRegStr HKCU "${PDFMENU}" "MUIVerb" "ورقة"
  WriteRegStr HKCU "${PDFMENU}" "Icon" "$INSTDIR\Waraqa.exe"
  WriteRegStr HKCU "${PDFMENU}" "SubCommands" ""
  WriteRegStr HKCU "${PDFMENU}" "MultiSelectModel" "Player"
  !insertmacro QUICK merge "دمج الملفات المحددة"
  !insertmacro QUICK compress "ضغط"
  !insertmacro QUICK word "تحويل إلى Word"
  !insertmacro QUICK sign "توقيع"
  WriteRegStr HKCU "${DESKMENU}" "MUIVerb" "فتح ورقة"
  WriteRegStr HKCU "${DESKMENU}" "Icon" "$INSTDIR\Waraqa.exe"
  WriteRegStr HKCU "${DESKMENU}\command" "" '"$INSTDIR\Waraqa.exe" --open'

SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Waraqa.exe /F'
  Sleep 1000
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\ورقة.lnk"
  RMDir /r "$SMPROGRAMS\Waraqa"
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegKey HKCU "Software\Waraqa"
  DeleteRegKey HKCU "${PDFMENU}"
  DeleteRegKey HKCU "${DESKMENU}"
SectionEnd
