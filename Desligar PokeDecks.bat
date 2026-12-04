@echo off
rem Desliga o PokeDecks: site, coletores e banco local. Os dados ficam guardados.
cd /d "%~dp0"
where pwsh >nul 2>nul && (set "PS=pwsh") || (set "PS=powershell")
%PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\pokedecks.ps1" desligar
if errorlevel 1 (echo. & pause) else (timeout /t 8)
