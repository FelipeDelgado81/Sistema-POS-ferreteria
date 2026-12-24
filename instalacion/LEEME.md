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

El código es privado: si se abre una ventana de GitHub, elige **Sign in with your browser** y entra con la cuenta
dueña del código. Si dice `Repository not found`, entraste con otra cuenta.

Windows recuerda esa entrada, y con ella se puede cambiar el código. Si otras personas usan la misma cuenta de
Windows, bórrala al terminar: menú Inicio, **Administrador de credenciales > Credenciales de Windows**,
`git:https://github.com`, **Quitar**. El sistema sigue funcionando igual; solo la pedirá de nuevo al actualizar.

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

Si pide entrar a GitHub, hazlo igual que en la instalación.

```powershell
powershell -ExecutionPolicy Bypass -File instalacion\instalar.ps1
```

Los datos se conservan, y antes de actualizar se guarda un respaldo.

El instalador cierra `C:\ferreteria-pos` y `C:\ferreteria-respaldos` a las demás cuentas de Windows. Por eso, para
entrar a ellas hay que usar siempre PowerShell como administrador.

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

También vuelven los usuarios y las contraseñas de ese día: al terminar, revísalos en la pantalla **Usuarios**. Usa
solo respaldos hechos por este sistema, porque al restaurarlos se ejecuta lo que traen.

Muestra los respaldos para elegir uno. En un computador nuevo, instala primero el sistema y luego indica el
archivo del pendrive:

```powershell
powershell -ExecutionPolicy Bypass -File instalacion\restaurar.ps1 E:\ferreteria-respaldos\ferreteria-2026-01-31.dump
```

## Impresora de tickets y cajón

Sirve cualquier impresora térmica de 80 o 58 mm que entienda ESC/POS, que son casi todas. El cajón va conectado a
la impresora con su propio cable, no al computador.

1. Conecta la impresora, instala su controlador (viene con ella o está en la página de la marca) y revisa que
   aparezca en **Configuración > Bluetooth y dispositivos > Impresoras y escáneres**.
2. En el sistema, entra como administrador a **Impresora**, elígela, escribe los datos de la ferretería y guarda.
3. Aprieta **Imprimir una prueba**. Si salen letras raras en vez de tildes, marca «Imprimir sin tildes».

Desde ahí sale un ticket al terminar cada venta, y el cajón se abre cuando la venta lleva efectivo. Para abrirlo sin
vender está el botón **Abrir cajón** en la pantalla Caja. En el Historial se puede imprimir una copia.

El ticket dice **NO ES BOLETA**: es un comprobante interno, y la boleta hay que seguir emitiéndola como hasta ahora.

## Ver el resumen en el celular

Es opcional. El computador envía cada 5 minutos los totales de ventas y ganancia, y cuántos productos hay que
reponer, a una página privada en Cloudflare. No envía fiados, clientes ni RUT. Sin internet se sigue vendiendo
igual, y el resumen se pone al día cuando vuelve la conexión.

1. Crea una cuenta gratuita en <https://dash.cloudflare.com/sign-up> y confirma tu correo.
2. En PowerShell como administrador:

```powershell
cd C:\ferreteria-pos
```

```powershell
npm.cmd run celular
```

Se abre el navegador para autorizar la conexión. La primera vez también pide elegir un nombre para la dirección:
puede ser cualquiera que esté libre. Al terminar cierra tu cuenta de Cloudflare en ese computador, y muestra la
dirección y la clave. **Anota la clave**, porque no se vuelve a mostrar, y reinicia el computador.

En el celular se entra una vez con la clave y dura 90 días. Si pierdes el teléfono o la clave, repite el segundo
paso: la clave cambia y se cierran las entradas anteriores.

Para dejar de enviar, borra de `.env.local` las líneas que empiezan con `RESUMEN_` y reinicia el computador.

## Pruebas de la boleta con el SII

Todavía no es para emitir boletas a clientes. Sirve para que el SII apruebe el sistema: entrega una lista de ventas
inventadas, el sistema las convierte en boletas firmadas, y se suben a mano a su sitio de pruebas. Este comando
no se conecta con el SII ni toca las ventas de la ferretería, que sigue emitiendo como hoy.

Los pasos en el sitio del SII los hace el representante legal, con su certificado digital. Si el correo del SII dice
algo distinto de esta guía, sigue el correo.

**1. Pedir las pruebas**

1. Postular la empresa al [ambiente de pruebas](https://www.sii.cl/servicios_online/1039-postulacion-1184.html), si
   aún no está habilitada.
2. [Pedir el set de pruebas de boletas](https://www4.sii.cl/certBolElectDteInternet/?SET=1) y guardar el archivo.
   El SII habla de 10 a 15 días hábiles de revisión.

**2. Preparar el computador**

En PowerShell como administrador, dentro de `C:\ferreteria-pos`:

```powershell
npm.cmd run boleta-pruebas
```

La primera vez pregunta los datos de la ferretería y crea la carpeta `C:\ferreteria-boletas-prueba`. Copia ahí el
certificado digital (`.pfx` o `.p12`) y el set de pruebas (`.txt`). **No compartas esa carpeta ni la copies al
pendrive.** La clave del certificado se pide cada vez y no se guarda.

**3. Crear y subir los archivos, todo el mismo día**

Otra empresa contó que tuvo 24 horas desde que bajó los folios, así que no los pidas antes.

1. [Pedir folios de prueba](https://maullin.sii.cl/cvc_cgi/dte/of_solicita_folios) de boleta electrónica, tantos como
   casos traiga el set, y guardar el archivo en `C:\ferreteria-boletas-prueba\folios`.
2. Ejecutar otra vez `npm.cmd run boleta-pruebas`. Muestra lo que entendió del set: compáralo con el del SII antes
   de aceptar.
3. [Subir los dos archivos](https://maullin.sii.cl/cgi_dte/UPL/DTEauth?1) en el orden que indica, y anotar el número de
   envío del primero.
4. [Pedir la revisión](https://www4.sii.cl/certBolElectDteInternet/?SET=2) con ese número.

Si el SII objeta algo, guarda el mensaje completo y no borres la carpeta. Para repetir, pide folios nuevos y ejecuta
el comando otra vez.

**4. Detenerse ahí**

Con el visto bueno, el SII ofrece hacer la **declaración de cumplimiento**. No la hagas todavía: autoriza al sistema
a emitir de verdad, y el SII permite un solo sistema de boletas a la vez. Se hace el día acordado para el cambio.

## Si algo falla

- **La página no abre:** espera un minuto, porque el sistema se vuelve a encender solo. Si sigue igual,
  el motivo está en `C:\ferreteria-pos\logs\servidor.log`.
- **Olvidaste la contraseña de administrador:** en PowerShell como administrador, dentro de
  `C:\ferreteria-pos`, ejecuta `npm.cmd run crear-admin` con el mismo nombre de usuario.
- **El celular muestra cifras antiguas:** revisa la hora que sale arriba. Si el computador está encendido y con
  internet, el motivo está en `C:\ferreteria-pos\logs\servidor.log`.
- **No sale el ticket o no se abre el cajón:** la venta igual queda guardada, y la pantalla dice el motivo. Prueba
  desde la pantalla Impresora. Si no lo explica, el detalle está en `C:\ferreteria-pos\logs\servidor.log`.
- **Aparece un aviso del respaldo:** el motivo está en `C:\ferreteria-pos\logs\respaldo.log`.
