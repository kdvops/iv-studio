; IV Studio's installer in its own colours (electron-builder includes this file by name).
; The welcome and finish pages and the strip along the top of every page use the app's near-black and cream;
; the middle of each page is drawn by Windows and keeps its own colours. The artwork (installerSidebar.bmp,
; uninstallerSidebar.bmp, installerHeader.bmp) is made by build/installer-art.py from the app's eye art.

!define MUI_BGCOLOR "100C0E"
!define MUI_TEXTCOLOR "F4ECDC"

; A welcome page before the install choices, with the eye down the side.
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to IV Studio"
  !define MUI_WELCOMEPAGE_TEXT "Make films with MiniMax H3 on your own computer or your own cloud: hunt a few takes, pick the one you like and finish it at full size.$\r$\n$\r$\nYour projects, renders and settings are kept when you update.$\r$\n$\r$\nClick Next to continue."
  !insertmacro MUI_PAGE_WELCOME
!macroend

; electron-builder's own finish page (its StartApp and "Run IV Studio"), plus one thing: Windows draws a themed
; checkbox's label in its own black, unreadable on the dark page. Taking the theme off that one checkbox lets it
; take the page's cream text on near-black.
!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW ivFinishShow
  !endif
  !insertmacro MUI_PAGE_FINISH
  !ifndef HIDE_RUN_AFTER_FINISH
    ; after MUI_PAGE_FINISH, which declares $mui.FinishPage.Run
    Function ivFinishShow
      Push $0
      StrCpy $0 $mui.FinishPage.Run
      System::Call 'uxtheme::SetWindowTheme(p r0, w " ", w " ")'
      SetCtlColors $0 "${MUI_TEXTCOLOR}" "${MUI_BGCOLOR}"
      Pop $0
    FunctionEnd
  !endif
!macroend

; An update first runs the old version's uninstaller, which moves every old file out of the install folder. If any
; file there is in use (an antivirus scan, IV Studio's MCP server started again by Claude Desktop or Codex, an ffmpeg
; still finishing) it puts the files back and stops with code 2, and the installer used to stop too, with "Failed to
; uninstall old application files ... : 2" (GitHub #45). Now it closes everything running from the install folder,
; waits, and tries the old uninstaller once more; if that still can't, it installs over the old files instead of
; stopping (the old uninstaller has put its files back, so nothing is missing). The two macros replace
; electron-builder's own check of the uninstaller's result (installUtil.nsh handleUninstallResult).
!macro ivUninstallCheck
  ${if} ${Errors}
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  ${elseif} $R0 != 0
    DetailPrint `The old version's uninstaller stopped (code $R0): something in "$INSTDIR" is in use. Closing what runs from there and trying again.`
    Push $0
    nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR', 'CurrentCultureIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId -Force }"`
    Pop $0
    Pop $0
    Sleep 2000
    ClearErrors
    Push $rootKey_uninstallResult
    Call uninstallOldVersion
    ${if} ${Errors}
    ${orif} $R0 != 0
      DetailPrint `The old version's files are still in use (code $R0): installing over them.`
      ClearErrors
    ${endif}
  ${endif}
!macroend
!macro customUnInstallCheck
  !insertmacro ivUninstallCheck
  ; an install for everyone removes a per-user one next (customUnInstallCheckCurrentUser), so it waits for that
  ${if} $installMode != "all"
    Call ivPutAllBack
  ${endif}
!macroend
!macro customUnInstallCheckCurrentUser
  !insertmacro ivUninstallCheck
  Call ivPutAllBack
!macroend

; ---------- the person's own folders inside the program folder ----------
; An update runs the old version's uninstaller, and that removes the whole install folder, with anything the person
; keeps there: up to 1.3.1, Settings let them move their data folder into it, and a ComfyUI or their videos can be
; there too. So before the old uninstaller runs, everything that isn't the program's (ivWhose) is moved to
; "<install folder> (kept while updating)" beside it, a rename on the same drive, and moved back right after. If it
; can't be moved, nothing is removed and the installer stops and says so. This has to be in the new installer: the
; uninstaller that runs is the old version's. The new uninstaller does the same for itself (customRemoveFiles).
; An installer that was cut off leaves that folder behind; the next one puts it back first, and so does IV Studio when
; it opens (datafolder.js recoverKept, with the same words).
!define IV_KEPT_SUFFIX " (kept while updating)"

!macro ivKeepFunctions UN
  Var ivDir  ; the install folder
  Var ivKept ; where its other files wait
  Var ivName
  Var ivFind
  Var ivMine ; "1": $ivName is the person's, not the program's
  Var ivBad  ; what couldn't be moved, or ""
  Var ivTry

  ; The program's own names: the same list as PROGRAM_NAMES in src/service/portableupdate.js.
  Function ${UN}ivWhose
    StrCpy $ivMine "0"
    StrCmp $ivName "." whoseDone
    StrCmp $ivName ".." whoseDone
    StrCmp $ivName "${APP_EXECUTABLE_FILENAME}" whoseDone
    StrCmp $ivName "${UNINSTALL_FILENAME}" whoseDone
    StrCmp $ivName "uninstallerIcon.ico" whoseDone
    StrCmp $ivName "LICENSE.electron.txt" whoseDone
    StrCmp $ivName "LICENSES.chromium.html" whoseDone
    StrCmp $ivName "icudtl.dat" whoseDone
    StrCmp $ivName "snapshot_blob.bin" whoseDone
    StrCmp $ivName "v8_context_snapshot.bin" whoseDone
    StrCmp $ivName "vk_swiftshader_icd.json" whoseDone
    StrCmp $ivName "locales" whoseDone
    StrCmp $ivName "resources" whoseDone
    ; .dll and .pak files (a folder with such a name is the person's)
    IfFileExists "$ivDir\$ivName\*.*" whoseMine
    Push $0
    StrCpy $0 $ivName "" -4
    StrCmp $0 ".dll" whosePop
    StrCmp $0 ".pak" whosePop
    Pop $0
    whoseMine:
    StrCpy $ivMine "1"
    Return
    whosePop:
    Pop $0
    whoseDone:
  FunctionEnd

  ; Everything of the person's from $ivDir to $ivKept. Starts the listing again after each move.
  Function ${UN}ivMoveOut
    StrCpy $ivBad ""
    outAgain:
    ClearErrors
    FindFirst $ivFind $ivName "$ivDir\*.*"
    outNext:
    StrCmp $ivName "" outDone
    Call ${UN}ivWhose
    StrCmp $ivMine "1" outMove
    FindNext $ivFind $ivName
    Goto outNext
    outMove:
    FindClose $ivFind
    CreateDirectory "$ivKept"
    ClearErrors
    Rename "$ivDir\$ivName" "$ivKept\$ivName"
    IfErrors 0 outAgain
    StrCpy $ivBad "$ivDir\$ivName"
    ClearErrors
    Return
    outDone:
    FindClose $ivFind
    ClearErrors
  FunctionEnd

  ; Everything in $ivKept back into $ivDir. $ivBad is $ivKept when something had to stay there.
  Function ${UN}ivMoveBack
    StrCpy $ivBad ""
    IfFileExists "$ivKept\*.*" 0 backDone
    CreateDirectory "$ivDir"
    FindFirst $ivFind $ivName "$ivKept\*.*"
    backNext:
    StrCmp $ivName "" backEnd
    StrCmp $ivName "." backSkip
    StrCmp $ivName ".." backSkip
    Rename "$ivKept\$ivName" "$ivDir\$ivName"
    backSkip:
    FindNext $ivFind $ivName
    Goto backNext
    backEnd:
    FindClose $ivFind
    RMDir "$ivKept" ; only when it's empty
    IfFileExists "$ivKept\*.*" 0 backDone
    StrCpy $ivBad "$ivKept"
    backDone:
    ClearErrors
  FunctionEnd

  ; Sets the person's files in $ivDir aside, waiting for IV Studio to close and then closing what runs from there.
  ; $ivBad is "" when that worked (or there were none); otherwise everything is back where it was.
  Function ${UN}ivSetAside
    StrCpy $ivBad ""
    StrCmp $ivDir "" asideDone
    StrCpy $ivKept "$ivDir${IV_KEPT_SUFFIX}"
    Call ${UN}ivMoveBack ; left by an installer that was cut off
    StrCpy $ivBad ""
    IfFileExists "$ivDir\*.*" 0 asideDone
    StrCpy $ivTry 0
    asideTry:
    Call ${UN}ivMoveOut
    StrCmp $ivBad "" asideDone
    IntOp $ivTry $ivTry + 1
    IntCmp $ivTry 6 0 asideWait asideWait
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDCANCEL asideFail
    Push $0
    System::Call 'kernel32::SetEnvironmentVariable(t "IV_DIR", t "$ivDir")'
    System::Call 'kernel32::SetEnvironmentVariable(t "IV_SELF", t "$EXEPATH")'
    nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith($$env:IV_DIR + '\', 'CurrentCultureIgnoreCase') -and $$_.Path -ne $$env:IV_SELF} | % { Stop-Process -Id $$_.ProcessId -Force }"`
    Pop $0
    Pop $0
    asideWait:
    IntCmp $ivTry 12 asideFail 0 asideFail
    Sleep 500
    Goto asideTry
    asideFail:
    Push $ivBad
    Call ${UN}ivMoveBack
    Pop $ivBad
    asideDone:
    ClearErrors
  FunctionEnd
!macroend

; electron-builder puts this before its install section, so the section below runs first.
!macro customHeader
  !ifdef BUILD_UNINSTALLER
    !insertmacro ivKeepFunctions "un."
  !else
    !insertmacro ivKeepFunctions ""
    Var ivDirA ; the per-user install
    Var ivDirB ; the one for everyone

    Function ivPutOneBack
      StrCmp $ivDir "" oneDone
      StrCpy $ivKept "$ivDir${IV_KEPT_SUFFIX}"
      Call ivMoveBack
      StrCmp $ivBad "" oneDone
      MessageBox MB_OK|MB_ICONEXCLAMATION "Some of your files couldn't be moved back into the IV Studio folder. They are safe here:$\r$\n$\r$\n$ivBad" /SD IDOK
      oneDone:
    FunctionEnd

    Function ivPutAllBack
      StrCpy $ivDir $ivDirA
      Call ivPutOneBack
      StrCpy $ivDir $ivDirB
      Call ivPutOneBack
    FunctionEnd

    Function ivKeepBefore
      ; the folder being installed into, when an earlier installer was cut off after the old version was gone
      StrCpy $ivDir $INSTDIR
      StrCpy $ivKept "$ivDir${IV_KEPT_SUFFIX}"
      Call ivMoveBack

      ; the installs the next section removes (uninstallOldVersion)
      ReadRegStr $ivDirA HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      StrCpy $ivDirB ""
      StrCpy $ivTry $installMode
      ${if} $hasPerMachineInstallation == "1"
      ${andIf} ${Silent}
        StrCpy $ivTry "all" ; what the install section switches to
      ${endif}
      ${if} $ivTry == "all"
        ReadRegStr $ivDirB HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${endif}
      ${if} $ivDirB == $ivDirA
        StrCpy $ivDirB ""
      ${endif}
      ClearErrors

      StrCpy $ivDir $ivDirA
      Call ivSetAside
      ${if} $ivBad == ""
        StrCpy $ivDir $ivDirB
        Call ivSetAside
      ${endif}
      ${if} $ivBad != ""
        StrCpy $ivName $ivBad
        Push $ivName
        Call ivPutAllBack
        Pop $ivName
        MessageBox MB_OK|MB_ICONEXCLAMATION "IV Studio wasn't updated, so nothing of yours is lost.$\r$\n$\r$\nThis is inside the folder IV Studio is installed in, and it's in use:$\r$\n$ivName$\r$\n$\r$\nClose what is using it and update again. Better still, move it out of there (your data folder: Settings, Data folder)."
        SetErrorLevel 2
        Quit
      ${endif}
    FunctionEnd

    Section "-ivKeepData"
      ; a silent update of an install for everyone starts itself again as administrator; that one does this
      ${if} $hasPerMachineInstallation == "1"
      ${andIf} ${Silent}
      ${andIfNot} ${UAC_IsAdmin}
        DetailPrint "Continuing as administrator"
      ${else}
        Call ivKeepBefore
      ${endif}
    SectionEnd
  !endif
!macroend

; The uninstaller's own removal: electron-builder's (uninstaller.nsh, "delete the installed files"), with the person's
; files set aside around it.
!macro customRemoveFiles
  StrCpy $ivDir $INSTDIR
  Call un.ivSetAside
  ${if} $ivBad != ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "This is inside the folder IV Studio is installed in, and it's in use:$\r$\n$ivBad$\r$\n$\r$\nClose what is using it and try again. Nothing was removed." /SD IDOK
    SetErrorLevel 2
    Quit
  ${endif}

  ${if} ${isUpdated}
    CreateDirectory "$PLUGINSDIR\old-install"

    Push ""
    Call un.atomicRMDir
    Pop $R0

    ${if} $R0 != 0
      DetailPrint "File is busy, aborting: $R0"

      Push ""
      Call un.restoreFiles
      Pop $R0

      Call un.ivMoveBack
      Abort `Can't rename "$INSTDIR" to "$PLUGINSDIR\old-install".`
    ${endif}
  ${endif}

  SetOutPath $TEMP
  RMDir /r $INSTDIR
  Call un.ivMoveBack
!macroend
