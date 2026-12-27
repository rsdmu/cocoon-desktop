; Read by electron-builder (`nsis.include` in electron-builder.nsis.yml).
;
; Uninstalling keeps what the person made in Cocoon, unless they say otherwise. « No » is the button
; already chosen, and the answer when nobody is there to give one (/S). An update asks nothing.
; Cocoon's own window starts it with the answer: --content=keep, days90 or delete (removal.ts).

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Installed for everybody, $APPDATA is the folder of all accounts: the data is in that of the person.
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endIf}
    Push $R5
    Push $R6
    ; Electron names this folder after `name` in package.json. The key that opens the conversations is in it too.
    StrCpy $R7 "$APPDATA\@cocoon\desktop"
    ${if} ${FileExists} "$R7\cocoon-state\*.*"
      ${GetParameters} $R5
      StrCpy $R6 ""
      ClearErrors
      ${GetOptions} $R5 "--content=" $R6
      ClearErrors

      ${if} $R6 == ""
        StrCpy $R6 "keep"
        StrCpy $R8 "Also delete what you made in Cocoon: conversations, working documents, settings and copies of replaced files?$\r$\n$\r$\nFiles you saved in your own folders stay.$\r$\n$\r$\nIf you choose No, you will find them again when you reinstall Cocoon, for as long as its settings keep them. To delete them later, delete this folder:$\r$\n$R7"
        ${if} $LANGUAGE == 3084
        ${orIf} $LANGUAGE == 1036
          StrCpy $R8 "Supprimer aussi ce que vous avez fait dans Cocoon : conversations, documents de travail, paramètres et copies des fichiers remplacés?$\r$\n$\r$\nLes fichiers enregistrés dans vos dossiers restent.$\r$\n$\r$\nSi vous choisissez Non, vous les retrouverez en réinstallant Cocoon, tant que ses paramètres les conservent. Pour les supprimer plus tard, supprimez ce dossier :$\r$\n$R7"
        ${endIf}
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$R8" /SD IDNO IDNO cocoonAnswered
        StrCpy $R6 "days90"
        StrCpy $R8 "Delete it all now? This cannot be undone.$\r$\n$\r$\nIf you choose No, Windows deletes it in 90 days. If you open Cocoon again before then, everything stays."
        ${if} $LANGUAGE == 3084
        ${orIf} $LANGUAGE == 1036
          StrCpy $R8 "Tout supprimer maintenant? Cette action est définitive.$\r$\n$\r$\nSi vous choisissez Non, Windows le supprimera dans 90 jours. Si vous rouvrez Cocoon avant, tout reste."
        ${endIf}
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$R8" /SD IDNO IDNO cocoonAnswered
        StrCpy $R6 "delete"
        cocoonAnswered:
      ${endIf}

      ; An earlier « in 90 days » no longer holds: the last answer does.
      Delete "$R7\cocoon-state\removed"
      ${if} $R6 == "days90"
        InitPluginsDir
        File "/oname=$PLUGINSDIR\later.ps1" "${BUILD_RESOURCES_DIR}\installer\later.ps1"
        nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\later.ps1"`
        Pop $R5
        ${if} $R5 != "0"
          StrCpy $R8 "Windows did not accept to delete it in 90 days: what you made in Cocoon stays. To delete it, delete this folder:$\r$\n$R7"
          ${if} $LANGUAGE == 3084
          ${orIf} $LANGUAGE == 1036
            StrCpy $R8 "Windows n’a pas accepté de le supprimer dans 90 jours : ce que vous avez fait dans Cocoon reste. Pour le supprimer, supprimez ce dossier :$\r$\n$R7"
          ${endIf}
          MessageBox MB_OK|MB_ICONINFORMATION "$R8" /SD IDOK
        ${endIf}
      ${elseIf} $R6 == "delete"
        RMDir /r "$R7"
        ; Goes only when it is empty.
        RMDir "$APPDATA\@cocoon"
      ${endIf}
      ; Several gigabytes, and none of it is the person's: the assistant leaves with the app.
      RMDir /r "$R7\cocoon-state\models"
    ${endIf}
    Pop $R6
    Pop $R5
    ; Every way out passes here: the rest of the uninstaller looks for its shortcuts and keys where it put them.
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
