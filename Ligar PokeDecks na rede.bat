@echo off
rem Liga o PokeDecks para os aparelhos da rede local: versao de producao do site, banco, fila da Liga e atualizacao.
cd /d "%~dp0"
where pwsh >nul 2>nul && (set "PS=pwsh") || (set "PS=powershell")
%PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\pokedecks.ps1" ligar -Rede
if errorlevel 1 (echo. & pause) else (timeout /t 8)
