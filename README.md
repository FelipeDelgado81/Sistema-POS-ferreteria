# Sistema POS Ferreteria

Aplicacion web para gestion de una ferreteria familiar: inventario, punto de venta, clientes y fiados, proveedores, caja, reportes y dashboard.

## Estado actual

El proyecto esta en fase de MVP frontend. La navegacion principal, layout y pantallas base ya existen, pero varios modulos aun trabajan con datos simulados desde `src/mock`.

Modulos disponibles:

- Login propio: usuarios y contraseñas en la base local, con rol de administrador o vendedor.
- Dashboard con metricas y graficos simulados.
- Inventario con CRUD local, filtros, alertas de stock e ingreso de mercaderia.
- POS con carrito, búsqueda, precio minorista o mayorista, cantidades con decimales, descuentos y pago en efectivo, tarjeta, transferencia o fiado.
- Cotizaciones: se guardan desde el POS, se imprimen o descargan en PDF y se pasan a venta. Mientras no vencen, se cobra el precio cotizado.
- Impresora de tickets y cajón de dinero, por ESC/POS. El ticket es un comprobante interno: no es boleta.
- Clientes y fiados con vista de consulta simulada.
- Proveedores con vista de consulta simulada.
- Caja con cierre y cuadre simulado.
- Reportes con graficos simulados.

## Stack

- React 19
- Vite 8
- React Router DOM 7
- TailwindCSS 4
- Axios
- Recharts
- Lucide React
- Vitest + Testing Library
- Express 5 y PostgreSQL 17
- `@react-pdf/renderer` instalado para comprobantes PDF

## Requisitos

- Node.js compatible con Vite 8.
- npm.

## Instalacion

```bash
npm install
```

## Desarrollo

Solo frontend:

```bash
npm run dev
```

La app se ejecuta en el puerto que indique Vite en consola.

Frontend + API local, en dos terminales:

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Vite reenvía `/api` a la API, así que el navegador usa una sola dirección.

Base de datos local (PostgreSQL 17):

```bash
npm run preparar-base
```

La primera vez crea la base y guarda su clave en `.env.local`. Después de bajar cambios, aplica las
migraciones nuevas de `db/migrations`. Con PostgreSQL de Homebrew, antepón `PGUSER=$(whoami)`.

Para probar el respaldo y la restauración con un PostgreSQL de verdad, indica uno de prueba. Crea su propia
base y la borra al final:

```bash
PRUEBA_PG=postgres://postgres:clave@localhost:5432/postgres npm run test:run
```

Para instalarlo en la ferretería, sigue [instalacion/LEEME.md](instalacion/LEEME.md).

No subir archivos `.env.local` ni secretos reales al repositorio.

Para crear el primer administrador, o recuperar el acceso si olvidó su contraseña:

```bash
npm run crear-admin
```

Los demás usuarios se crean desde el sistema, en la pantalla Usuarios.

## Scripts

```bash
npm run lint
npm run test:run
npm run build
npm run preview
npm run dev:web
```

Antes de cerrar un commit funcional se deben ejecutar:

```bash
npm run lint
npm run test:run
npm run build
```

## Estructura principal

```txt
src/
  components/
    layout/
    shared/
  hooks/
  mock/
  pages/
    auth/
    caja/
    clientes/
    dashboard/
    inventario/
    proveedores/
    reportes/
    ventas/
  services/
  test/
```

## Proximos hitos

1. Mantener lint, tests y build en verde.
2. Documentar variables de entorno futuras en `.env.example`.
3. Probar la API localmente.
4. Conectar inventario a datos reales.
5. Conectar POS a ventas reales con descuento de stock atomico.

## Alcance del MVP

Incluido:

- Una ferreteria.
- Inventario.
- POS.
- Clientes y fiados.
- Proveedores.
- Caja.
- Reportes.
- Comprobante interno no tributario.

Excluido por ahora:

- Facturacion electronica SII.
- Multi-sucursal.
- App movil nativa.
- E-commerce.
- SaaS multi-tenant.
