@echo off
rem Lo ejecuta Windows cada hora (ver instalar.ps1).
rem %1 es la ruta de node.exe.
cd /d "%~dp0.."
if not exist logs mkdir logs
rem Sin esto, el programa ya preparado queda en una carpeta temporal que pueden compartir otras cuentas.
set TSX_DISABLE_CACHE=1
"%~1" --import tsx --env-file=.env.local server/respaldar.ts >> logs\respaldo.log 2>&1
