// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const get = async (ruta: string) => {
  const res = await request(app).get(`/api${ruta}`).set('Cookie', COOKIE);
  expect(res.status).toBe(200);
  return res.body;
};
const reporte = (periodo: string) => get(`/reportes?periodo=${periodo}`);
const ponerFecha = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });

let martillo: string;
let clavo: string;
const producto = (nombre: string, categoria: string | null) =>
  base.insertar(
    `insert into productos (codigo_barra, nombre, categoria_id, stock, stock_minimo)
     values ($1, $1, (select id from categorias where nombre = $2), 5, 2) returning id`,
    [nombre, categoria],
  );
// Venta de un producto con costo unitario 400. `total` puede ser menor si hubo descuento.
const vender = (fecha: string, productoId: string, cantidad: number, precio: number, extra: { total?: number; estado?: string } = {}) =>
  base.filas(
    `with v as (
       insert into ventas (fecha, total, medio_pago, estado) values ($1, $2, 'efectivo', $3) returning id
     )
     insert into detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, precio_compra_unitario, total)
     select id, $4, $5::int, $6::int, 400, $5::int * $6::int from v`,
    [fecha, extra.total ?? cantidad * precio, extra.estado ?? 'completada', productoId, cantidad, precio],
  );

beforeEach(async () => {
  await reiniciar();
  await base.db.exec('truncate ventas, clientes, productos cascade');
  martillo = await producto('Martillo', 'Herramientas');
  clavo = await producto('Clavo', null);
  // 23:30 del miércoles 23 de diciembre en Chile; en UTC ya es 24.
  ponerFecha('2026-12-24T02:30:00Z');
});
afterEach(() => vi.useRealTimers());
afterAll(() => base.db.close());

describe('GET /api/dashboard', () => {
  it('sin datos responde todo en cero', async () => {
    const body = await get('/dashboard');
    expect(body).toMatchObject({
      ventasHoy: 0, ventasHoyTrend: null, productosBajoStock: 0,
      nuevosClientesMes: 0, crecimientoSemanal: null, topProductos: [],
    });
    expect(body.ventasSemana).toHaveLength(7);
  });

  it('suma por día de Chile y compara con ayer y con la semana pasada', async () => {
    await vender('2026-12-24T02:00:00Z', martillo, 1, 1500); // hoy, 23:00
    await vender('2026-12-23T03:00:00Z', martillo, 1, 1500); // hoy, 00:00
    await vender('2026-12-23T02:59:00Z', martillo, 1, 2000); // ayer, 23:59
    await vender('2026-12-23T15:00:00Z', martillo, 1, 9999, { estado: 'anulada' });
    await vender('2026-12-15T15:00:00Z', martillo, 1, 4000); // semana pasada
    const body = await get('/dashboard');
    expect(body).toMatchObject({ ventasHoy: 3000, ventasHoyTrend: 50, crecimientoSemanal: 25 });
    expect(body.ventasSemana).toEqual([
      { name: 'Jue', total: 0 }, { name: 'Vie', total: 0 }, { name: 'Sáb', total: 0 }, { name: 'Dom', total: 0 },
      { name: 'Lun', total: 0 }, { name: 'Mar', total: 2000 }, { name: 'Mié', total: 3000 },
    ]);
  });

  it('muestra los 5 productos más vendidos de los últimos 30 días', async () => {
    await vender('2026-12-20T15:00:00Z', martillo, 2, 1000);
    await vender('2026-12-21T15:00:00Z', martillo, 1, 1000);
    await vender('2026-12-20T15:00:00Z', clavo, 50, 10);
    await vender('2026-11-01T15:00:00Z', martillo, 100, 1000);
    for (const [i, nombre] of ['A', 'B', 'C', 'D'].entries()) {
      await vender('2026-12-20T15:00:00Z', await producto(nombre, null), 10 + i, 1);
    }
    const { topProductos } = await get('/dashboard');
    expect(topProductos.map((p: { nombre: string }) => p.nombre)).toEqual(['Clavo', 'D', 'C', 'B', 'A']);
    expect(topProductos[0]).toEqual({ nombre: 'Clavo', unidad: 'unidad', cantidad: 50, total: 500 });
  });

  it('cuenta los productos con poco stock y los clientes nuevos del mes', async () => {
    await base.db.exec(`
      update productos set stock = 2 where nombre = 'Martillo';
      insert into productos (codigo_barra, nombre, activo) values ('x', 'Inactivo', false);
      insert into clientes (razon_social, created_at) values
        ('Nuevo', '2026-12-01T03:00:00Z'), ('Antiguo', '2026-12-01T02:59:00Z');
    `);
    expect(await get('/dashboard')).toMatchObject({ productosBajoStock: 1, nuevosClientesMes: 1 });
  });

  it('no se salta un día en el cambio de hora', async () => {
    ponerFecha('2026-09-07T03:30:00Z'); // 00:30 del lunes 7; el domingo 6 duró 23 horas
    await vender('2026-09-06T15:00:00Z', martillo, 1, 1000);
    const { ventasSemana } = await get('/dashboard');
    expect(ventasSemana.slice(-2)).toEqual([{ name: 'Dom', total: 1000 }, { name: 'Lun', total: 0 }]);
  });
});

describe('GET /api/reportes', () => {
  it('calcula ingresos, costo, ganancia sin IVA y categorías', async () => {
    await vender('2026-12-10T15:00:00Z', martillo, 3, 1000, { total: 2700 }); // con descuento
    await vender('2026-12-23T15:00:00Z', clavo, 1, 1000);
    await vender('2026-12-23T15:00:00Z', clavo, 1, 1000, { estado: 'anulada' });
    await vender('2026-12-01T02:59:00Z', clavo, 1, 1000); // 30 de noviembre en Chile
    const body = await reporte('mes');
    expect(body).toMatchObject({
      // 3.700 con IVA son 3.109 sin IVA; los costos ya se guardan sin IVA.
      ingresosBrutos: 3700, ventasSinIva: 3109, costoMercaderia: 1600, margenBruto: 1509, clientesAtendidos: 2,
      ventasPorCategoria: [
        { name: 'Herramientas', total: 3000, value: 75 },
        { name: 'Sin categoría', total: 1000, value: 25 },
      ],
    });
    expect(body.evolucionVentas).toHaveLength(23);
    expect(body.evolucionVentas[9]).toEqual({ name: '10', total: 2700 });
    expect(body.evolucionVentas[22]).toEqual({ name: '23', total: 1000 });
  });

  it('descuenta lo devuelto de los ingresos, el costo, las categorías y los más vendidos', async () => {
    await vender('2026-12-23T15:00:00Z', martillo, 3, 1000, { total: 2700 });
    await vender('2026-12-23T15:00:00Z', clavo, 1, 1000);
    await base.db.exec(`
      update detalle_ventas set cantidad_devuelta = 1, total_devuelto = 1000;
      update ventas set devuelto = case total when 2700 then 900 else 1000 end;
    `);
    expect(await reporte('mes')).toMatchObject({
      ingresosBrutos: 1800, costoMercaderia: 800, clientesAtendidos: 1,
      ventasPorCategoria: [{ name: 'Herramientas', total: 2000, value: 100 }],
    });
    const { ventasHoy, topProductos } = await get('/dashboard');
    expect(ventasHoy).toBe(1800);
    expect(topProductos).toEqual([{ nombre: 'Martillo', unidad: 'unidad', cantidad: 2, total: 2000 }]);
  });

  it('agrupa cada período en su propia escala', async () => {
    await vender('2026-12-23T03:10:00Z', martillo, 1, 1); // hoy, 00:10
    await vender('2026-12-24T02:10:00Z', martillo, 1, 10); // hoy, 23:10
    await vender('2026-12-17T15:00:00Z', martillo, 1, 100);
    await vender('2026-10-01T15:00:00Z', martillo, 1, 1000);
    await vender('2026-01-01T15:00:00Z', martillo, 1, 10000);
    await vender('2025-12-31T15:00:00Z', martillo, 1, 100000);

    const hoy = await reporte('hoy');
    expect(hoy.ingresosBrutos).toBe(11);
    expect(hoy.evolucionVentas).toHaveLength(24);
    expect(hoy.evolucionVentas[0]).toEqual({ name: '0h', total: 1 });
    expect(hoy.evolucionVentas[23]).toEqual({ name: '23h', total: 10 });

    const semana = await reporte('semana');
    expect(semana.ingresosBrutos).toBe(111);
    expect(semana.evolucionVentas[0]).toEqual({ name: 'Jue', total: 100 });

    const trimestre = await reporte('trimestre');
    expect(trimestre.evolucionVentas).toEqual([
      { name: 'Oct 2026', total: 1000 }, { name: 'Nov 2026', total: 0 }, { name: 'Dic 2026', total: 111 },
    ]);

    const anio = await reporte('anio');
    expect(anio.ingresosBrutos).toBe(11111);
    expect(anio.evolucionVentas[0]).toEqual({ name: 'Ene', total: 10000 });
  });

  it('sin ventas responde en cero, y un período desconocido usa el mes', async () => {
    const body = await reporte('siglo');
    expect(body).toMatchObject({ ingresosBrutos: 0, margenBruto: 0, clientesAtendidos: 0, ventasPorCategoria: [] });
    expect(body.evolucionVentas).toHaveLength(23);
  });

  it('la semana no se salta un día en el cambio de hora', async () => {
    ponerFecha('2026-09-07T03:30:00Z');
    await vender('2026-09-06T15:00:00Z', martillo, 1, 1000);
    expect((await reporte('semana')).evolucionVentas.slice(-2)).toEqual([
      { name: 'Dom', total: 1000 }, { name: 'Lun', total: 0 },
    ]);
  });
});

it('dashboard y reportes suman todas las ventas aunque pasen de 1.000', async () => {
  await base.filas(
    `with v as (
       insert into ventas (fecha, total, medio_pago)
       select '2026-12-23T15:00:00Z', 10, 'efectivo' from generate_series(1, 1500) returning id
     )
     insert into detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, precio_compra_unitario, total)
     select id, $1, 1, 10, 4, 10 from v`,
    [martillo],
  );
  expect((await get('/dashboard')).ventasHoy).toBe(15000);
  expect(await reporte('hoy')).toMatchObject({ ingresosBrutos: 15000, costoMercaderia: 6000 });
});
