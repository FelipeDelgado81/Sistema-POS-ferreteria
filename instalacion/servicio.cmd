@echo off
rem Lo ejecuta Windows al encender el computador (ver instalar.ps1).
rem %1 es la ruta de node.exe.
cd /d "%~dp0.."
if not exist logs mkdir logs
rem Sin esto, el programa ya preparado queda en una carpeta temporal que pueden compartir otras cuentas.
set TSX_DISABLE_CACHE=1
if exist logs\servidor.log for %%A in (logs\servidor.log) do if %%~zA gtr 5000000 move /y logs\servidor.log logs\servidor-anterior.log >nul
"%~1" --import tsx --env-file=.env.local server/index.ts >> logs\servidor.log 2>&1
