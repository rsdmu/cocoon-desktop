; Read by electron-builder (`nsis.include` in electron-builder.nsis.yml).
;
; Uninstalling keeps what the person made in Cocoon, unless they say otherwise. « No » is the button
; already chosen, and the answer when nobody is there to give one (/S). An update asks nothing.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Installed for everybody, $APPDATA is the folder of all accounts: the data is in that of the person.
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endIf}
    ; Electron names this folder after `name` in package.json. The key that opens the conversations is in it too.
    StrCpy $R7 "$APPDATA\@cocoon\desktop"
    ${if} ${FileExists} "$R7\cocoon-state\*.*"
      StrCpy $R8 "Also delete what you made in Cocoon: conversations, working documents, settings and copies of replaced files?$\r$\n$\r$\nThis cannot be undone. Files you saved in your own folders stay.$\r$\n$\r$\nIf you choose No, you will find them again when you reinstall Cocoon, for as long as its settings keep them. To delete them later, delete this folder:$\r$\n$R7"
      ${if} $LANGUAGE == 3084
      ${orIf} $LANGUAGE == 1036
        StrCpy $R8 "Supprimer aussi ce que vous avez fait dans Cocoon : conversations, documents de travail, paramètres et copies des fichiers remplacés?$\r$\n$\r$\nCette action est définitive. Les fichiers enregistrés dans vos dossiers restent.$\r$\n$\r$\nSi vous choisissez Non, vous les retrouverez en réinstallant Cocoon, tant que ses paramètres les conservent. Pour les supprimer plus tard, supprimez ce dossier :$\r$\n$R7"
      ${endIf}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$R8" /SD IDNO IDNO cocoonDataStays
      RMDir /r "$R7"
      ; Goes only when it is empty.
      RMDir "$APPDATA\@cocoon"
      cocoonDataStays:
    ${endIf}
    ; Every way out passes here: the rest of the uninstaller looks for its shortcuts and keys where it put them.
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
