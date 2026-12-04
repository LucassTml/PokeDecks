@echo off
rem Copia o banco inteiro do PokeDecks para backup\pokedecks-dados-*.tgz, para levar a outro computador.
cd /d "%~dp0"
where pwsh >nul 2>nul && (set "PS=pwsh") || (set "PS=powershell")
%PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\scripts\pokedecks.ps1" exportar
echo. & pause
