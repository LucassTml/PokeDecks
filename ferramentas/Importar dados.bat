@echo off
rem Restaura neste computador o arquivo mais novo de backup\pokedecks-dados-*.tgz.
cd /d "%~dp0"
where pwsh >nul 2>nul && (set "PS=pwsh") || (set "PS=powershell")
%PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\scripts\pokedecks.ps1" importar
echo. & pause
