# Vuelve a los datos de un respaldo. Antes guarda los actuales.
# Uso, en PowerShell como administrador y desde la carpeta del sistema:
#   powershell -ExecutionPolicy Bypass -File instalacion\restaurar.ps1 [archivo]
#Requires -RunAsAdministrator
param(
  [string]$Archivo,
  [switch]$SinConfirmar  # Solo para la prueba automática, que no puede escribir la confirmación.
)

$ErrorActionPreference = 'Stop'
$tareas = 'Ferreteria POS', 'Ferreteria POS - Respaldo'
if ($Archivo) { $Archivo = (Resolve-Path -LiteralPath $Archivo).ProviderPath }
Set-Location (Split-Path -Parent $PSScriptRoot)

$opciones = @()
if ($Archivo) { $opciones += $Archivo }
if ($SinConfirmar) { $opciones += '--si' }

# Que nadie venda ni se respalde mientras se cambian los datos.
Write-Host 'Apagando el sistema'
$codigo = 1
try {
  $tareas | ForEach-Object { Disable-ScheduledTask $_ | Out-Null; Stop-ScheduledTask $_ }
  Start-Sleep -Seconds 3
  node.exe --import tsx --env-file=.env.local server/restaurar.ts $opciones
  $codigo = $LASTEXITCODE
}
finally {
  $tareas | ForEach-Object { Enable-ScheduledTask $_ | Out-Null }
  Start-ScheduledTask $tareas[0]
}
if ($codigo -ne 0) { throw 'No se restauró el respaldo.' }

foreach ($intento in 1..30) {
  try {
    Invoke-RestMethod http://127.0.0.1:3001/api/health -TimeoutSec 2 | Out-Null
    Write-Host 'Listo. El sistema está encendido otra vez.' -ForegroundColor Green
    exit 0
  } catch { Start-Sleep -Seconds 1 }
}
throw 'Los datos se restauraron, pero el sistema no respondió. El motivo está en logs\servidor.log'
