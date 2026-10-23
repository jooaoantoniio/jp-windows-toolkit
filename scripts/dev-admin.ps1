# Abre o JP Windows Toolkit em modo de desenvolvimento COMO ADMINISTRADOR.
# O `tauri dev` não consegue elevar o app a partir de um terminal comum (erro 740), então este script
# abre uma janela do PowerShell elevada (UAC) na pasta do projeto e roda `npm run tauri dev` nela.
$project = Split-Path -Parent $PSScriptRoot
# `npm.cmd` (não `npm.ps1`) e política Bypass só nesta janela: a política do sistema não é alterada.
$command = "Set-Location -LiteralPath '$project'; npm.cmd run tauri dev"
Start-Process -FilePath "powershell.exe" -Verb RunAs -ArgumentList @("-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $command)
