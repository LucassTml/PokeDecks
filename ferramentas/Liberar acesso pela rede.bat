@echo off
rem Uma vez por computador, como administrador: abre o site (porta 3000) para a rede privada e fecha as portas do banco.
cd /d "%~dp0"
where pwsh >nul 2>nul && (set "PS=pwsh") || (set "PS=powershell")
%PS% -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\scripts\pokedecks.ps1" liberar-rede
echo. & pause
