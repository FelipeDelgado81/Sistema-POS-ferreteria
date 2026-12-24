# Instalar en Windows

Para un solo computador con Windows 10 u 11. Internet solo hace falta para instalar y actualizar.

## 1. Instalar los programas

Abre el menú Inicio, escribe `PowerShell`, haz clic derecho y elige **Ejecutar como administrador**.

```powershell
winget install -e --id OpenJS.NodeJS.LTS
```

```powershell
winget install -e --id Git.Git
```

```powershell
winget install -e --id PostgreSQL.PostgreSQL.17 --interactive
```

El último abre un instalador. Te pedirá **elegir una contraseña: anótala**. En lo demás, deja lo que
viene marcado. Al final desmarca "Stack Builder", que no se usa.

## 2. Descargar e instalar el sistema

Cierra PowerShell y ábrelo otra vez como administrador, para que reconozca los programas nuevos.

```powershell
git clone -b develop https://github.com/FelipeDelgado81/Sistema-POS-ferreteria.git C:\ferreteria-pos
```

```powershell
cd C:\ferreteria-pos
```

```powershell
powershell -ExecutionPolicy Bypass -File instalacion\instalar.ps1
```

Te pedirá la contraseña de PostgreSQL y después los datos de tu usuario administrador. Las contraseñas
no se ven al escribirlas.

Al terminar queda el acceso directo **Ferretería** en el escritorio. El sistema parte solo con Windows.

## Actualizar

En PowerShell como administrador, con la ferretería sin vender: el sistema se apaga unos minutos.

```powershell
cd C:\ferreteria-pos
```

```powershell
git pull
```

```powershell
powershell -ExecutionPolicy Bypass -File instalacion\instalar.ps1
```

Los datos se conservan, y antes de actualizar se guarda un respaldo.

## Respaldos

El sistema guarda solo un respaldo por día en `C:\ferreteria-respaldos`, y lo renueva cada hora mientras el
computador está encendido. Conserva los 30 últimos y borra los más antiguos. Si deja de hacerse por más de
dos días, el administrador ve un aviso arriba en la pantalla.

Los respaldos tienen los datos de los clientes: no los envíes por correo ni los subas a GitHub.

### Segunda copia en un pendrive

Si falla el disco del computador, se pierden los datos y también los respaldos de ese disco. Para que cada
respaldo se copie además a un pendrive que quede siempre conectado, abre PowerShell como administrador.
Cambia `E:` por la letra del pendrive:

```powershell
cd C:\ferreteria-pos
```

```powershell
Add-Content .env.local "RESPALDO_COPIA=E:\ferreteria-respaldos" -Encoding ascii
```

```powershell
Start-ScheduledTask 'Ferreteria POS - Respaldo'
```

En un minuto debe aparecer el archivo del día en el pendrive. Guárdalo bien: quien lo tenga puede leer los
datos.

### Volver a un respaldo

Reemplaza **todos** los datos actuales por los del respaldo. Antes guarda los actuales, por si te arrepientes.
En PowerShell como administrador, dentro de `C:\ferreteria-pos`:

```powershell
powershell -ExecutionPolicy Bypass -File instalacion\restaurar.ps1
```

Muestra los respaldos para elegir uno. En un computador nuevo, instala primero el sistema y luego indica el
archivo del pendrive:

```powershell
powershell -ExecutionPolicy Bypass -File instalacion\restaurar.ps1 E:\ferreteria-respaldos\ferreteria-2026-01-31.dump
```

## Si algo falla

- **La página no abre:** espera un minuto, porque el sistema se vuelve a encender solo. Si sigue igual,
  el motivo está en `C:\ferreteria-pos\logs\servidor.log`.
- **Olvidaste la contraseña de administrador:** en PowerShell como administrador, dentro de
  `C:\ferreteria-pos`, ejecuta `npm.cmd run crear-admin` con el mismo nombre de usuario.
- **Aparece un aviso del respaldo:** el motivo está en `C:\ferreteria-pos\logs\respaldo.log`.
