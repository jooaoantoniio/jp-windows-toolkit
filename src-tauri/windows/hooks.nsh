; Ganchos do instalador NSIS gerado pelo Tauri (ver tauri.conf.json > bundle.windows.nsis.installerHooks).
; O Tauri já cria o atalho no Menu Iniciar; aqui garantimos também o atalho na Área de Trabalho
; (mesmo nome do Tauri, então não duplica) e o removemos na desinstalação.

!macro NSIS_HOOK_POSTINSTALL
  CreateShortCut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$DESKTOP\${PRODUCTNAME}.lnk"
!macroend
