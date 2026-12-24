# Instala o actualiza el sistema en este computador. Se puede repetir sin perder datos.
# Uso, en PowerShell como administrador y desde la carpeta del sistema:
#   powershell -ExecutionPolicy Bypass -File instalacion\instalar.ps1
#Requires -RunAsAdministrator
param([switch]$SinAdministrador)  # Solo para la prueba automática, que no puede escribir una contraseña.

$ErrorActionPreference = 'Stop'
$tarea = 'Ferreteria POS'
$tareaRespaldo = 'Ferreteria POS - Respaldo'
# No usar localhost: Windows prueba primero por IPv6, donde el sistema no escucha,
# y pierde unos 2 segundos en cada conexión.
$url = 'http://127.0.0.1:3001'
$carpeta = Split-Path -Parent $PSScriptRoot
# La misma que usa server/lib/respaldo.ts.
$respaldos = Join-Path (Split-Path -Parent $carpeta) 'ferreteria-respaldos'
Set-Location $carpeta

function Paso([string]$texto) { Write-Host "`n== $texto" -ForegroundColor Cyan }
function Comando([scriptblock]$comando) {
  & $comando
  if ($LASTEXITCODE -ne 0) { throw "La instalación se detuvo: falló$comando" }
}

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { throw 'Falta Node.js. Instálalo y abre una ventana nueva de PowerShell.' }
if ([version](& node -p process.versions.node) -lt [version]'22.12') { throw 'Node.js es muy antiguo: instala la versión LTS.' }

# El sistema corre con una cuenta de Windows sin privilegios, que no puede leer
# las carpetas personales.
if ($carpeta -like "$(Split-Path -Parent $env:PUBLIC)\*") {
  throw 'Mueve la carpeta del sistema fuera de tu carpeta personal, por ejemplo a C:\ferreteria-pos.'
}

# Con el sistema encendido, Windows no deja reemplazar sus archivos.
$anterior = Get-ScheduledTask -TaskName $tarea -ErrorAction SilentlyContinue
if ($anterior) {
  Paso 'Apagando el sistema para actualizarlo'
  $anterior | Disable-ScheduledTask | Out-Null
  $anterior | Stop-ScheduledTask
  Start-Sleep -Seconds 3
}
$respaldoAnterior = Get-ScheduledTask -TaskName $tareaRespaldo -ErrorAction SilentlyContinue
if ($respaldoAnterior) {
  $respaldoAnterior | Disable-ScheduledTask | Out-Null
  $respaldoAnterior | Stop-ScheduledTask
}

# Los SID son iguales en cualquier idioma de Windows.
$administradores = 'S-1-5-32-544'; $sistema = 'S-1-5-18'; $servicio = 'S-1-5-19'

# Deja entrar solo a los administradores, a Windows y a la cuenta del servicio. En C:\, Windows
# deja que cualquier cuenta cambie las carpetas nuevas.
function Proteger([string]$ruta, [string]$permisoServicio) {
  # El dueño de un archivo siempre puede devolverse los permisos: que no quede ninguno ajeno.
  Comando { icacls $ruta /setowner "*$administradores" /T /L /Q | Out-Null }
  $acl = New-Object Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($regla in @($administradores, 'FullControl'), @($sistema, 'FullControl'), @($servicio, $permisoServicio)) {
    $cuentaRegla = [Security.Principal.SecurityIdentifier]$regla[0]
    $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($cuentaRegla, $regla[1], 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
  }
  [IO.Directory]::SetAccessControl($ruta, $acl)
  # Lo que hay adentro queda igual que la carpeta, sin permisos propios.
  if (Get-ChildItem -Force $ruta | Select-Object -First 1) { Comando { icacls "$ruta\*" /reset /T /L /Q | Out-Null } }
}

try {
  Paso 'Protegiendo las carpetas'
  # Antes que nada: lo que se descargue y la clave de la base nacen protegidos.
  Proteger $carpeta 'ReadAndExecute'
  New-Item -ItemType Directory -Force logs | Out-Null
  Comando { icacls logs /grant "*${servicio}:(OI)(CI)M" | Out-Null }
  # Los respaldos tienen los datos de los clientes.
  New-Item -ItemType Directory -Force $respaldos | Out-Null
  Proteger $respaldos 'Modify'

  Paso 'Descargando los componentes'
  Comando { npm.cmd ci --no-audit --no-fund }
  Paso 'Preparando las pantallas'
  Comando { npm.cmd run build }
  if ($anterior) {
    Paso 'Respaldando los datos antes de actualizar'
    npm.cmd run --silent respaldar
    # 2: el respaldo se hizo, pero falta la segunda copia, por ejemplo sin el pendrive.
    if ($LASTEXITCODE -notin 0, 2) { throw 'No se pudo respaldar, así que no se actualizó la base.' }
  }
  Paso 'Preparando la base de datos'
  Comando { npm.cmd run --silent preparar-base }

  Paso 'Dejando el sistema encendido junto con Windows'
  $cuenta = ([Security.Principal.SecurityIdentifier]$servicio).Translate([Security.Principal.NTAccount]).Value
  $accion = New-ScheduledTaskAction -Execute "$PSScriptRoot\servicio.cmd" -Argument "`"$($node.Source)`"" -WorkingDirectory $carpeta
  # Parte con Windows y, si se cayó, vuelve a partir en menos de un minuto.
  $inicios = @(
    New-ScheduledTaskTrigger -AtStartup
    New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
  )
  $opciones = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  $principal = New-ScheduledTaskPrincipal -UserId $cuenta -LogonType ServiceAccount
  Register-ScheduledTask -TaskName $tarea -Action $accion -Trigger $inicios -Settings $opciones -Principal $principal -Force | Out-Null

  Paso 'Programando el respaldo de los datos'
  # Cada hora, sobre el archivo del mismo día: no depende de que el computador
  # esté encendido a una hora fija.
  $accion = New-ScheduledTaskAction -Execute "$PSScriptRoot\respaldo.cmd" -Argument "`"$($node.Source)`"" -WorkingDirectory $carpeta
  $cadaHora = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 1)
  $opciones = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  Register-ScheduledTask -TaskName $tareaRespaldo -Action $accion -Trigger $cadaHora -Settings $opciones -Principal $principal -Force | Out-Null
}
catch {
  # Que un problema al actualizar no deje la ferretería sin sistema, si aún puede partir.
  if ($anterior) { $anterior | Enable-ScheduledTask | Out-Null }
  if ($respaldoAnterior) { $respaldoAnterior | Enable-ScheduledTask | Out-Null }
  throw
}
Start-ScheduledTask -TaskName $tarea
Start-ScheduledTask -TaskName $tareaRespaldo

$listo = $false
foreach ($intento in 1..30) {
  try { Invoke-RestMethod "$url/api/health" -TimeoutSec 2 | Out-Null; $listo = $true; break } catch { Start-Sleep -Seconds 1 }
}
if (-not $listo) { throw "El sistema no respondió. El motivo está en $carpeta\logs\servidor.log" }

$escritorio = [Environment]::GetFolderPath('CommonDesktopDirectory')
Set-Content -Path "$escritorio\Ferretería.url" -Value "[InternetShortcut]`r`nURL=$url"

if (-not $SinAdministrador) {
  Paso 'Usuario administrador'
  Comando { npm.cmd run --silent crear-admin -- --si-falta }
}

Write-Host "`nListo. Abre el acceso directo Ferretería del escritorio, o entra a $url" -ForegroundColor Green
Write-Host "Los respaldos quedan en $respaldos"
