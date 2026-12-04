@echo off
rem Liga o PokeDecks: banco local, site, fila da Liga e atualizacao do dia.
cd /d "%~dp0"
where pwsh >nul 2>nul && (set "PS=pwsh") || (set "PS=powershell")
%PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\pokedecks.ps1" ligar
if errorlevel 1 (echo. & pause) else (timeout /t 8)
