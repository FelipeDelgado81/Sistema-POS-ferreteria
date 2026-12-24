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

Los datos se conservan.

## Si algo falla

- **La página no abre:** espera un minuto, porque el sistema se vuelve a encender solo. Si sigue igual,
  el motivo está en `C:\ferreteria-pos\logs\servidor.log`.
- **Olvidaste la contraseña de administrador:** en PowerShell como administrador, dentro de
  `C:\ferreteria-pos`, ejecuta `npm.cmd run crear-admin` con el mismo nombre de usuario.
- **Los datos no se respaldan solos todavía.** No lo uses con ventas reales hasta tener el respaldo diario.
