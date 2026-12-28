; Warqly installer. Build: makensis -DVERSION=x.y.z -DSRC=<app folder> warqly.nsi
; Per-user install (no admin prompt). The app was called Waraqa / "ورقة" up to 1.6.1: those copies are
; removed, and their settings folder and "start with Windows" choice carry over.
Unicode true
SetCompressor /SOLID lzma
ManifestDPIAware true
!include "MUI2.nsh"
!include "FileFunc.nsh"

Name "ورقلي - Warqly"
OutFile "Warqly-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Warqly"
InstallDirRegKey HKCU "Software\Warqly" "InstallDir"
RequestExecutionLevel user

!define MUI_ICON "${SRC}\icon.ico"
!define MUI_UNICON "${SRC}\icon.ico"
!define MUI_CUSTOMFUNCTION_GUIINIT Window
!define MUI_PAGE_CUSTOMFUNCTION_SHOW Installing
AutoCloseWindow true  ; on to the last page
Page custom Start Chosen
!insertmacro MUI_PAGE_INSTFILES
Page custom Done Open
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Arabic"
Caption "تثبيت ورقلي"

; ---------------------------------------------------------------- the window
; Standard Windows controls in the app's own look, so the keyboard and screen readers work as usual.
; Every size below is in pixels at 100%, and grows with the display's scale.
!define PAPER F3F5F2
!define INK 16231F
!define MUTED 52635D
!define ACCENT 0F6B55
Var DPI
Var ART       ; the picture drawn for this scale
Var TITLE
Var BODY
Var STRONG
Var SMALL
Var DLG
Var PICTURE
Var FIRST     ; the controls of the first view, hidden when the folder is being chosen
Var FIRST2
Var FIRST3
Var FIRST4
Var FIRST5
Var PATH
Var HERE
Var HERE2
Var BROWSE
Var BROWSE2
Var HEAD      ; the line that counts while installing
Var NOTE
Var BAR

!macro PX OUT N
  IntOp ${OUT} ${N} * $DPI
  IntOp ${OUT} ${OUT} / 96
!macroend
!macro MOVE HWND X Y W H
  !insertmacro PX $R1 ${X}
  !insertmacro PX $R2 ${Y}
  !insertmacro PX $R3 ${W}
  !insertmacro PX $R4 ${H}
  System::Call 'user32::SetWindowPos(p ${HWND}, p 0, i R1, i R2, i R3, i R4, i 0x14)'
!macroend
!macro ITEM OUT KIND X Y W H TEXT FONT COLOR BACK
  !insertmacro PX $R1 ${X}
  !insertmacro PX $R2 ${Y}
  !insertmacro PX $R3 ${W}
  !insertmacro PX $R4 ${H}
  nsDialogs::CreateControl ${__NSD_${KIND}_CLASS} ${__NSD_${KIND}_STYLE} ${__NSD_${KIND}_EXSTYLE} $R1 $R2 $R3 $R4 "${TEXT}"
  Pop ${OUT}
  SendMessage ${OUT} ${WM_SETFONT} ${FONT} 1
  SetCtlColors ${OUT} ${COLOR} ${BACK}
!macroend
; A button in the app's colours: a link in the middle of a coloured shape with round corners. The link brings
; focus, Space and the pointer from Windows; the shape answers clicks beside the words.
!macro BUTTON OUT SHAPE X Y W H TEXT FONT COLOR BACK CLICK
  System::Call 'user32::GetDC(p $DLG) p .r5'
  System::Call 'gdi32::SelectObject(p r5, p ${FONT})'
  StrLen $R6 "${TEXT}"
  System::Call '*(i 0, i 0) p .R7'
  System::Call 'gdi32::GetTextExtentPoint32(p r5, t "${TEXT}", i R6, p R7)'
  System::Call '*$R7(i .R8, i .R9)'
  System::Free $R7
  System::Call 'user32::ReleaseDC(p $DLG, p r5)'
  !insertmacro PX $R1 ${X}
  !insertmacro PX $R2 ${Y}
  !insertmacro PX $R3 ${W}
  !insertmacro PX $R4 ${H}
  IntOp $R5 $R3 - $R8
  IntOp $R5 $R5 / 2
  IntOp $R5 $R5 + $R1
  IntOp $R6 $R4 - $R9
  IntOp $R6 $R6 / 2
  IntOp $R6 $R6 + $R2
  nsDialogs::CreateControl ${__NSD_Link_CLASS} ${__NSD_Link_STYLE} ${__NSD_Link_EXSTYLE} $R5 $R6 $R8 $R9 "${TEXT}"
  Pop ${OUT}
  SendMessage ${OUT} ${WM_SETFONT} ${FONT} 1
  SetCtlColors ${OUT} ${COLOR} ${BACK}
  ${NSD_OnClick} ${OUT} ${CLICK}
  !insertmacro ITEM ${SHAPE} Label ${X} ${Y} ${W} ${H} "" ${FONT} ${COLOR} ${BACK}
  !insertmacro PX $R1 18
  IntOp $R3 $R3 + 1
  IntOp $R4 $R4 + 1
  System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i R3, i R4, i R1, i R1) p .R2'
  System::Call 'user32::SetWindowRgn(p ${SHAPE}, p R2, i 1)'
  ${NSD_OnClick} ${SHAPE} ${CLICK}
!macroend

Function .onInit
  InitPluginsDir
  System::Call 'user32::GetDC(p 0) p .r0'
  System::Call 'gdi32::GetDeviceCaps(p r0, i 88) i .r1'
  System::Call 'user32::ReleaseDC(p 0, p r0)'
  StrCpy $DPI $1
FunctionEnd

!macro HIDE ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  ShowWindow $0 0
!macroend

Function Window
  SetOutPath $PLUGINSDIR
  File installer\ibm-plex-sans-arabic-400.ttf
  File installer\ibm-plex-sans-arabic-700.ttf
  System::Call 'gdi32::AddFontResourceEx(t "$PLUGINSDIR\ibm-plex-sans-arabic-400.ttf", i 0x10, p 0)'
  System::Call 'gdi32::AddFontResourceEx(t "$PLUGINSDIR\ibm-plex-sans-arabic-700.ttf", i 0x10, p 0)'
  CreateFont $TITLE "IBM Plex Sans Arabic" 19 700
  CreateFont $STRONG "IBM Plex Sans Arabic" 14 700
  CreateFont $BODY "IBM Plex Sans Arabic" 11 400
  CreateFont $SMALL "IBM Plex Sans Arabic" 9 400
  File installer\*.bmp
  StrCpy $ART 100
  ${If} $DPI >= 120
    StrCpy $ART 125
  ${EndIf}
  ${If} $DPI >= 144
    StrCpy $ART 150
  ${EndIf}
  ${If} $DPI >= 192
    StrCpy $ART 200
  ${EndIf}
  ; Only the pages are left in the window: the header, the grey line and the usual buttons are hidden.
  !insertmacro HIDE 1034
  !insertmacro HIDE 1035
  !insertmacro HIDE 1036
  !insertmacro HIDE 1037
  !insertmacro HIDE 1038
  !insertmacro HIDE 1039
  !insertmacro HIDE 1045
  !insertmacro HIDE 1046
  !insertmacro HIDE 1028
  !insertmacro HIDE 1256
  !insertmacro HIDE 1
  !insertmacro HIDE 2
  !insertmacro HIDE 3
  SetCtlColors $HWNDPARENT ${INK} ${PAPER}
  !insertmacro PX $1 600
  !insertmacro PX $2 290
  System::Call '*(i 0, i 0, i r1, i r2) p .r3'
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16) i .r4'
  System::Call 'user32::AdjustWindowRect(p r3, i r4, i 0)'
  System::Call '*$3(i .r5, i .r6, i .r7, i .r8)'
  System::Free $3
  IntOp $7 $7 - $5
  IntOp $8 $8 - $6
  System::Call 'user32::GetSystemMetrics(i 0) i .r5'
  System::Call 'user32::GetSystemMetrics(i 1) i .r6'
  IntOp $5 $5 - $7
  IntOp $5 $5 / 2
  IntOp $6 $6 - $8
  IntOp $6 $6 / 2
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r5, i r6, i r7, i r8, i 0x14)'
  GetDlgItem $0 $HWNDPARENT 1018
  !insertmacro MOVE $0 0 0 600 290
  GetDlgItem $0 $HWNDPARENT 1044
  !insertmacro MOVE $0 0 0 600 290
FunctionEnd

; An empty page with the sheet on its right.
!macro PAGE ART
  nsDialogs::Create 1018
  Pop $DLG
  SetCtlColors $DLG ${INK} ${PAPER}
  nsDialogs::SetRTL 1
  !insertmacro ITEM $PICTURE Bitmap 14 17 240 256 "" $BODY ${INK} ${PAPER}
  ${NSD_SetImage} $PICTURE "$PLUGINSDIR\${ART}-$ART.bmp" $0
!macroend

Function Start
  !insertmacro PAGE sheet
  SectionGetSize 0 $1  ; KB on the disk, to the nearest ten MB
  IntOp $1 $1 + 5120
  IntOp $1 $1 / 10240
  IntOp $1 $1 * 10
  !insertmacro ITEM $FIRST Label 272 52 310 44 "أدوات PDF على جهازك" $TITLE ${INK} ${PAPER}
  !insertmacro ITEM $FIRST2 Label 272 98 310 26 "يشغل $1 ميجابايت بعد التثبيت، ليعمل دون إنترنت." $BODY ${MUTED} ${PAPER}
  !insertmacro BUTTON $FIRST3 $FIRST5 272 142 132 48 "ثبّت" $STRONG FFFFFF ${ACCENT} Next
  !insertmacro ITEM $FIRST4 Link 272 204 96 28 "تغيير المجلد" $BODY ${ACCENT} ${PAPER}
  ${NSD_OnClick} $FIRST4 ChooseFolder

  !insertmacro ITEM $HEAD Label 272 52 310 44 "أين نثبّته؟" $TITLE ${INK} ${PAPER}
  !insertmacro ITEM $PATH Text 272 104 310 30 "$INSTDIR" $SMALL ${INK} FFFFFF
  System::Call 'user32::GetWindowLong(p $PATH, i -20) i .r0'
  IntOp $0 $0 & 0xFFBF8FFF  ; a path reads from the left
  System::Call 'user32::SetWindowLong(p $PATH, i -20, i r0)'
  !insertmacro BUTTON $HERE $HERE2 272 154 132 48 "ثبّت هنا" $STRONG FFFFFF ${ACCENT} Next
  !insertmacro BUTTON $BROWSE $BROWSE2 416 154 108 48 "استعراض" $BODY ${INK} FFFFFF Browse
  ShowWindow $HEAD 0
  ShowWindow $PATH 0
  ShowWindow $HERE 0
  ShowWindow $HERE2 0
  ShowWindow $BROWSE 0
  ShowWindow $BROWSE2 0
  ${NSD_SetFocus} $FIRST3
  nsDialogs::Show
FunctionEnd

Function Next
  Pop $0
  SendMessage $HWNDPARENT 0x408 1 0
FunctionEnd

Function ChooseFolder
  Pop $0
  ShowWindow $FIRST 0
  ShowWindow $FIRST2 0
  ShowWindow $FIRST3 0
  ShowWindow $FIRST4 0
  ShowWindow $FIRST5 0
  ShowWindow $HEAD 5
  ShowWindow $PATH 5
  ShowWindow $HERE 5
  ShowWindow $HERE2 5
  ShowWindow $BROWSE 5
  ShowWindow $BROWSE2 5
  ${NSD_SetFocus} $BROWSE
FunctionEnd

Function Browse
  Pop $0
  ${NSD_GetText} $PATH $1
  nsDialogs::SelectFolderDialog "أين نثبّت ورقلي؟" "$1"
  Pop $0
  ${If} $0 != error
    ${GetFileName} $0 $1
    ${If} $1 != "Warqly"  ; its own folder, never loose among the user's files
      StrCpy $1 $0 1 -1
      ${If} $1 == "\"
        StrCpy $0 $0 -1
      ${EndIf}
      StrCpy $0 "$0\Warqly"
    ${EndIf}
    ${NSD_SetText} $PATH $0
  ${EndIf}
FunctionEnd

; The folder is tried before anything is removed or copied.
Function Chosen
  ${NSD_GetText} $PATH $1
  ${If} $1 != ""  ; a folder typed by hand may be another program's, whose files have the same names as ours
    StrCpy $2 $1 1 -1
    ${If} $2 == "\"
      StrCpy $1 $1 -1
    ${EndIf}
    ${GetFileName} $1 $2
    ${If} $2 != "Warqly"
    ${AndIfNot} ${FileExists} "$1\Warqly.exe"
      StrCpy $1 "$1\Warqly"
      ${NSD_SetText} $PATH $1
    ${EndIf}
  ${EndIf}
  StrCpy $INSTDIR $1
  ${If} $INSTDIR != $1
  ${OrIf} $1 == ""
    MessageBox MB_OK|MB_ICONEXCLAMATION|MB_RTLREADING|MB_RIGHT "هذا المسار غير صحيح. اختر مجلدًا آخر."
    Abort
  ${EndIf}
  ClearErrors
  CreateDirectory "$INSTDIR"
  FileOpen $0 "$INSTDIR\warqly.tmp" w
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION|MB_RTLREADING|MB_RIGHT "لا يسمح ويندوز بالكتابة في هذا المجلد. اختر مجلدًا آخر."
    Abort
  ${EndIf}
  FileClose $0
  Delete "$INSTDIR\warqly.tmp"
  SectionGetSize 0 $2
  IntOp $2 $2 / 1024
  ${GetRoot} "$INSTDIR" $3
  ${DriveSpace} "$3\" "/D=F /S=M" $4
  ${If} $4 != ""
  ${AndIf} $4 < $2
    MessageBox MB_OK|MB_ICONEXCLAMATION|MB_RTLREADING|MB_RIGHT "المساحة المتبقية $4 ميجابايت، ويحتاج ورقلي إلى $2. اختر قرصًا آخر أو أفرغ مساحة."
    Abort
  ${EndIf}
FunctionEnd

Function Installing
  FindWindow $DLG "#32770" "" $HWNDPARENT
  !insertmacro MOVE $DLG 0 0 600 290
  SetCtlColors $DLG ${INK} ${PAPER}
  GetDlgItem $0 $DLG 1027
  ShowWindow $0 0
  GetDlgItem $0 $DLG 1016
  ShowWindow $0 0
  GetDlgItem $0 $DLG 1006
  ShowWindow $0 0
  System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i 0x5000000E, i 0, i 0, i 10, i 10, p $DLG, p 0, p 0, p 0) p .s'
  Pop $PICTURE
  !insertmacro MOVE $PICTURE 346 17 240 256
  ${NSD_SetImage} $PICTURE "$PLUGINSDIR\sheet-$ART.bmp" $0
  System::Call 'user32::CreateWindowEx(i 0x3000, t "STATIC", t "جارٍ التثبيت…", i 0x50000000, i 0, i 0, i 10, i 10, p $DLG, p 0, p 0, p 0) p .s'
  Pop $HEAD
  !insertmacro MOVE $HEAD 18 74 310 44
  SendMessage $HEAD ${WM_SETFONT} $TITLE 1
  SetCtlColors $HEAD ${INK} ${PAPER}
  System::Call 'user32::CreateWindowEx(i 0x3000, t "STATIC", t "قد يستغرق دقيقة.", i 0x50000000, i 0, i 0, i 10, i 10, p $DLG, p 0, p 0, p 0) p .s'
  Pop $NOTE
  !insertmacro MOVE $NOTE 18 154 310 28
  SendMessage $NOTE ${WM_SETFONT} $BODY 1
  SetCtlColors $NOTE ${MUTED} ${PAPER}
  GetDlgItem $0 $DLG 1004
  ShowWindow $0 0
  System::Call 'user32::CreateWindowEx(i 0, t "msctls_progress32", t "", i 0x50000001, i 0, i 0, i 10, i 10, p $DLG, p 0, p 0, p 0) p .s'
  Pop $BAR
  System::Call 'uxtheme::SetWindowTheme(p $BAR, w " ", w " ")'  ; or Windows keeps it green
  System::Call 'user32::SetWindowLong(p $BAR, i -20, i 0)'  ; no sunken edge
  !insertmacro MOVE $BAR 36 126 292 14
  System::Call 'user32::SetWindowPos(p $BAR, p 0, i 0, i 0, i 0, i 0, i 0x37)'
  SendMessage $BAR 0x409 0 0x4EC1F2   ; PBM_SETBARCOLOR F2C14E
  SendMessage $BAR 0x2001 0 0xE4E8E2  ; PBM_SETBKCOLOR E2E8E4
FunctionEnd

; While files are being written the window can't be closed; this gives its X back.
!macro CANCLOSE
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 1
  System::Call 'user32::GetSystemMenu(p $HWNDPARENT, i 0) p .r0'
  System::Call 'user32::EnableMenuItem(p r0, i 0xF060, i 0)'
!macroend

; How much has been copied, and what comes now. Windows' own bar counts files, and stood still through the
; large ones, so this one goes by size: PERCENT is each part's place among the app's 700 MB.
; If a part can't be written, it can be tried again, or the window says that the install is not complete.
!macro WRITTEN PART
  ${If} ${Errors}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION|MB_RTLREADING|MB_RIGHT "تعذّرت كتابة بعض الملفات. أغلق ورقلي وأي برنامج يستعمل مجلده، وتأكد من المساحة، ثم أعد المحاولة." /SD IDCANCEL IDRETRY part${PART}
    ${IfNot} ${Silent}
      SendMessage $HEAD ${WM_SETTEXT} 0 "STR:لم يكتمل التثبيت"
      SendMessage $NOTE ${WM_SETTEXT} 0 "STR:أغلق النافذة، ثم افتح ملف التثبيت مرة أخرى."
      ShowWindow $BAR 0
      !insertmacro CANCLOSE
    ${EndIf}
    SetErrorLevel 2
    Abort
  ${EndIf}
!macroend
!macro STEP PERCENT NOW
  !ifdef PART
    !insertmacro WRITTEN ${PART}
    !undef PART
  !endif
  !define PART ${PERCENT}
  part${PERCENT}:
  ClearErrors
  ${IfNot} ${Silent}
    SendMessage $BAR 0x402 ${PERCENT} 0  ; PBM_SETPOS
    SendMessage $HEAD ${WM_SETTEXT} 0 "STR:جارٍ التثبيت… ${PERCENT}%"
    !if ${PERCENT} < 98
      SendMessage $NOTE ${WM_SETTEXT} 0 "STR:${NOW} قد يستغرق دقيقة."
    !else
      SendMessage $NOTE ${WM_SETTEXT} 0 "STR:${NOW}"
    !endif
  ${EndIf}
!macroend

Function Done
  !insertmacro PAGE done
  !insertmacro ITEM $0 Label 272 60 310 44 "ورقلي جاهز" $TITLE ${INK} ${PAPER}
  !insertmacro ITEM $0 Label 272 106 310 26 "انقر أي ملف PDF بالزر الأيمن واختر «ورقلي»." $BODY ${MUTED} ${PAPER}
  !insertmacro BUTTON $FIRST3 $FIRST5 272 152 160 48 "افتح ورقلي" $STRONG FFFFFF ${ACCENT} Next
  ${NSD_SetFocus} $FIRST3
  !insertmacro CANCLOSE  ; closes without opening the app
  nsDialogs::Show
FunctionEnd

Function Open
  Exec '"$INSTDIR\Warqly.exe"'
FunctionEnd

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Warqly"
; Right-click menus (per user, no admin): "ورقلي" on PDF/Word/PowerPoint/Excel files and pictures and "فتح ورقلي"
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
  SetOverwrite try  ; a file that can't be written is told by WRITTEN, not by Windows' own question
  !insertmacro STEP 0 "نسخ الواجهة."
  SetOutPath "$INSTDIR\resources"
  File "${SRC}\resources\*.*"
  File /r "${SRC}\resources\web"
  File /r "${SRC}\resources\api"
  !insertmacro STEP 1 "نسخ لغات التعرّف على النص."
  SetOutPath "$INSTDIR\resources\runtime"
  File "${SRC}\resources\runtime\*.*"
  File /r "${SRC}\resources\runtime\tessdata"
  !insertmacro STEP 6 "نسخ أدوات التعرّف على النص."
  File /r "${SRC}\resources\runtime\Library"
  !insertmacro STEP 24 "نسخ محرّك الملفات."
  File /r /x tessdata /x Library /x Lib "${SRC}\resources\runtime\*.*"
  File /r /x site-packages "${SRC}\resources\runtime\Lib"
  !insertmacro STEP 27 "نسخ أدوات Word وExcel."
  SetOutPath "$INSTDIR\resources\runtime\Lib\site-packages"
  File /r "${SRC}\resources\runtime\Lib\site-packages\docx"
  File /r "${SRC}\resources\runtime\Lib\site-packages\pptx"
  File /r "${SRC}\resources\runtime\Lib\site-packages\openpyxl"
  File /r "${SRC}\resources\runtime\Lib\site-packages\xlsxwriter"
  File /r "${SRC}\resources\runtime\Lib\site-packages\lxml"
  !insertmacro STEP 30 "نسخ أدوات PDF."
  File /r /x docx /x pptx /x openpyxl /x xlsxwriter /x lxml "${SRC}\resources\runtime\Lib\site-packages\*.*"
  !insertmacro STEP 48 "نسخ البرنامج."
  SetOutPath "$INSTDIR"
  File /r "${SRC}\locales"
  !insertmacro STEP 55 "نسخ البرنامج."
  File /x Warqly.exe "${SRC}\*.*"
  !insertmacro STEP 63 "نسخ أكبر ملف في البرنامج."
  File "${SRC}\Warqly.exe"
  !insertmacro STEP 98 "إنشاء الاختصارات."
  SetOutPath "$INSTDIR"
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
  !insertmacro FILEVERB .jpg
  !insertmacro FILEVERB .jpeg
  !insertmacro FILEVERB .png
  !insertmacro FILEVERB .heic
  !insertmacro FILEVERB .heif
  WriteRegStr HKCU "${DESKMENU}" "MUIVerb" "فتح ورقلي"
  WriteRegStr HKCU "${DESKMENU}" "Icon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${DESKMENU}\command" "" '"$INSTDIR\Warqly.exe" --radial'

SectionEnd

Section "Uninstall"
  SetAutoClose false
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
  DeleteRegKey HKCU "${FILEMENU}\.jpg\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.jpeg\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.png\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.heic\shell\Warqly"
  DeleteRegKey HKCU "${FILEMENU}\.heif\shell\Warqly"
  DeleteRegKey HKCU "${DESKMENU}"
SectionEnd
