@echo off
rem Gera uma nova versao do Toolkit Tecnico em dist\ (executavel unico completo, instalador e um .exe por modulo).
rem Uso:  build.bat                  (versao atual do package.json)
rem       build.bat -Version 1.2.0    (muda a versao e gera)
rem       build.bat -SkipTests       (sem testes)
rem       build.bat -SkipModules     (so o completo e o instalador, sem os .exe por modulo)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-release.ps1" %*
if errorlevel 1 goto falhou
rem Sucesso: abre a pasta com os arquivos gerados (a nao ser com JP_NO_EXPLORER=1).
if not "%JP_NO_EXPLORER%"=="1" start "" explorer "%~dp0dist"
exit /b 0
:falhou
echo.
echo *** O build FALHOU. Veja as mensagens acima. ***
rem Pausa para a janela nao fechar quando aberto com dois cliques.
if not "%JP_NO_PAUSE%"=="1" pause
exit /b 1
