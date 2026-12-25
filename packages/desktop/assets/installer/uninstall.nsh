; Read by electron-builder (`nsis.include` in electron-builder.nsis.yml).
;
; Uninstalling keeps what the person made in Cocoon, unless they say otherwise. « No » is the button
; already chosen, and the answer when nobody is there to give one (/S). An update asks nothing.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Electron names this folder after `name` in package.json. The key that opens the conversations is in it too.
    StrCpy $R7 "$APPDATA\@cocoon\desktop"
    ${if} ${FileExists} "$R7\cocoon-state\*.*"
      StrCpy $R8 "Also delete what you made in Cocoon: conversations, working documents, settings and copies of replaced files?$\r$\n$\r$\nThis cannot be undone. Files you saved in your own folders stay.$\r$\n$\r$\nIf you choose No, everything will be there if you install Cocoon again."
      ${if} $LANGUAGE == 3084
      ${orIf} $LANGUAGE == 1036
        StrCpy $R8 "Supprimer aussi ce que vous avez fait dans Cocoon : conversations, documents de travail, paramètres et copies des fichiers remplacés?$\r$\n$\r$\nCette action est définitive. Les fichiers enregistrés dans vos dossiers restent.$\r$\n$\r$\nSi vous choisissez Non, vous retrouverez tout en réinstallant Cocoon."
      ${endIf}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$R8" /SD IDNO IDNO cocoonDataStays
      RMDir /r "$R7"
      ; Goes only when it is empty.
      RMDir "$APPDATA\@cocoon"
      cocoonDataStays:
    ${endIf}
  ${endIf}
!macroend
