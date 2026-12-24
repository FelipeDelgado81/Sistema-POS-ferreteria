// @vitest-environment node
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const panel = async () => {
  const res = await request(app).get('/api/panel').set('Cookie', COOKIE);
  expect(res.status).toBe(200);
  return res.body;
};
const ponerFecha = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });

const producto = (nombre: string, { costo = 400, stock = 5, minimo = 2, activo = true } = {}) =>
  base.insertar(
    `insert into productos (codigo_barra, nombre, precio_compra, stock, stock_minimo, activo)
     values ($1, $1, $2, $3, $4, $5) returning id`,
    [nombre, costo, stock, minimo, activo],
  );
// `total` puede ser menor que el subtotal si hubo descuento.
const vender = (
  fecha: string, productoId: string, cantidad: number, precio: number,
  { costo = 400, total = cantidad * precio, estado = 'completada', medio = 'efectivo' } = {},
) =>
  base.filas(
    `with v as (
       insert into ventas (fecha, subtotal, total, medio_pago, estado) values ($1, $5::int * $6::int, $2, $7, $3) returning id
     )
     insert into detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, precio_compra_unitario, total)
     select id, $4, $5::int, $6::int, $8, $5::int * $6::int from v`,
    [fecha, total, estado, productoId, cantidad, precio, medio, costo],
  );

let martillo: string;

beforeEach(async () => {
  await reiniciar();
  await base.db.exec('truncate ventas, clientes, productos cascade');
  martillo = await producto('Martillo');
  ponerFecha('2026-12-23T18:00:00Z'); // miércoles 23 de diciembre, 15:00 en Chile
});
afterEach(() => vi.useRealTimers());
afterAll(() => base.db.close());

it('sin ventas responde en cero y sin comparaciones', async () => {
  const body = await panel();
  const cero = { ventas: 0, ganancia: 0, cantidad: 0, variacion: null };
  expect(body).toMatchObject({
    hoy: cero, mes: cero, ventasSinCosto: 0, productos: [],
    mediosPago: { efectivo: 0, tarjeta: 0, transferencia: 0, fiado: 0 },
    fiados: { total: 0, clientes: 0, atrasado: 0 },
  });
  expect(body.dias).toHaveLength(30);
});

it('compara hoy con el mismo día de la semana pasada, hasta la misma hora', async () => {
  await vender('2026-12-23T03:00:00Z', martillo, 1, 1190); // hoy, 00:00
  await vender('2026-12-23T17:00:00Z', martillo, 1, 1190); // hoy, 14:00
  await vender('2026-12-23T17:00:00Z', martillo, 9, 1190, { estado: 'anulada' });
  await vender('2026-12-23T02:59:00Z', martillo, 1, 5000); // ayer, 23:59
  await vender('2026-12-16T17:00:00Z', martillo, 1, 2000); // miércoles pasado, 14:00
  await vender('2026-12-16T19:00:00Z', martillo, 1, 9000); // miércoles pasado, 16:00
  // 2.380 con IVA son 2.000 sin IVA, menos 800 de costo.
  expect((await panel()).hoy).toEqual({ ventas: 2380, ganancia: 1200, cantidad: 2, variacion: 19 });
});

it('compara el mes con el anterior hasta el mismo día', async () => {
  await vender('2026-12-01T03:00:00Z', martillo, 1, 3000);
  await vender('2026-12-01T02:59:00Z', martillo, 1, 7000); // 30 de noviembre en Chile
  await vender('2026-11-23T17:00:00Z', martillo, 1, 4000);
  await vender('2026-11-24T17:00:00Z', martillo, 1, 9000);
  expect((await panel()).mes).toMatchObject({ ventas: 3000, cantidad: 1, variacion: -25 });
});

it('el 31 se compara con el último día de un mes más corto', async () => {
  ponerFecha('2026-03-31T18:00:00Z');
  await vender('2026-03-10T15:00:00Z', martillo, 1, 1000);
  await vender('2026-02-28T15:00:00Z', martillo, 1, 500);
  await vender('2026-01-31T15:00:00Z', martillo, 1, 500);
  expect((await panel()).mes.variacion).toBe(100);
});

it('separa por día de Chile los últimos 30 días', async () => {
  await vender('2026-12-23T02:59:00Z', martillo, 1, 1190);
  await vender('2026-11-24T15:00:00Z', martillo, 1, 2380);
  await vender('2026-11-23T15:00:00Z', martillo, 1, 9999);
  const { dias } = await panel();
  expect(dias[0]).toEqual({ fecha: '2026-11-24', ventas: 2380, ganancia: 1600 });
  expect(dias[28]).toEqual({ fecha: '2026-12-22', ventas: 1190, ganancia: 600 });
  expect(dias[29]).toEqual({ fecha: '2026-12-23', ventas: 0, ganancia: 0 });
});

it('suma las ventas del mes por medio de pago', async () => {
  await vender('2026-12-10T15:00:00Z', martillo, 1, 1000);
  await vender('2026-12-11T15:00:00Z', martillo, 1, 2000, { medio: 'tarjeta' });
  await vender('2026-12-12T15:00:00Z', martillo, 1, 3000, { medio: 'transferencia' });
  await vender('2026-12-12T16:00:00Z', martillo, 1, 4000, { medio: 'fiado' });
  await vender('2026-11-12T15:00:00Z', martillo, 1, 9000);
  expect((await panel()).mediosPago).toEqual({ efectivo: 1000, tarjeta: 2000, transferencia: 3000, fiado: 4000 });
});

it('ordena los productos del mes por lo que dejaron de ganancia, con el descuento repartido', async () => {
  const taladro = await producto('Taladro');
  await vender('2026-12-10T15:00:00Z', martillo, 10, 595, { costo: 400 }); // 5.000 - 4.000
  await vender('2026-12-10T15:00:00Z', taladro, 1, 11900, { costo: 5000, total: 9520 }); // 8.000 - 5.000
  expect((await panel()).productos).toEqual([
    { nombre: 'Taladro', unidad: 'unidad', cantidad: 1, ventas: 9520, ganancia: 3000 },
    { nombre: 'Martillo', unidad: 'unidad', cantidad: 10, ventas: 5950, ganancia: 1000 },
  ]);
});

it('avisa cuánto se vendió en el mes de productos sin costo', async () => {
  await vender('2026-12-10T15:00:00Z', martillo, 1, 1000, { costo: 0 });
  await vender('2026-12-10T15:00:00Z', martillo, 1, 500);
  expect((await panel()).ventasSinCosto).toBe(1000);
});

it('suma lo que deben los clientes y lo que lleva más de 30 días, sin sus datos', async () => {
  await base.db.exec(`
    with c as (insert into clientes (razon_social) values ('Juan'), ('Rosa') returning id, razon_social)
    insert into fiados (cliente_id, saldo_pendiente, estado, fecha)
    select c.id, f.saldo, f.estado, f.fecha::timestamptz from c join (values
      ('Juan', 1000, 'pendiente', '2026-11-01T15:00:00Z'),
      ('Juan', 500, 'pendiente', '2026-12-20T15:00:00Z'),
      ('Rosa', 0, 'pagado', '2026-11-01T15:00:00Z')
    ) f (cliente, saldo, estado, fecha) on f.cliente = c.razon_social
  `);
  const body = await panel();
  expect(body.fiados).toEqual({ total: 1500, clientes: 1, atrasado: 1000 });
  expect(JSON.stringify(body)).not.toContain('Juan');
});

it('valoriza el inventario al costo y lista primero lo más urgente de reponer', async () => {
  await producto('Agotado', { stock: 0, minimo: 4 });
  await producto('Justo', { stock: 3, minimo: 3 });
  await producto('Sin costo', { costo: 0, stock: 9 });
  await producto('Retirado', { costo: 0, stock: 0, activo: false });
  expect((await panel()).inventario).toEqual({
    valor: 5 * 400 + 3 * 400,
    sinCosto: 1,
    bajoStock: 2,
    porContar: 0,
    porReponer: [
      { nombre: 'Agotado', unidad: 'unidad', stock: 0, minimo: 4 },
      { nombre: 'Justo', unidad: 'unidad', stock: 3, minimo: 3 },
    ],
  });
});

it('avisa lo que se vendió sin stock, sin restarlo del valor del inventario', async () => {
  const id = await producto('Agotado', { stock: -2 });
  await vender('2026-12-23T15:00:00Z', id, 2, 1000);
  await base.db.exec('update detalle_ventas set sin_stock = 2');
  expect((await panel()).inventario).toMatchObject({ valor: 5 * 400, porContar: 1 });
});

it('descuenta lo devuelto de ventas, ganancia, productos y medios de pago', async () => {
  const taladro = await producto('Taladro', { costo: 0 });
  await vender('2026-12-23T15:00:00Z', martillo, 3, 1190, { total: 3570 });
  await vender('2026-12-23T15:00:00Z', taladro, 1, 1000, { costo: 0, medio: 'tarjeta' });
  await base.db.exec(`
    update detalle_ventas set cantidad_devuelta = 1, total_devuelto = precio_unitario;
    update ventas v set devuelto = d.total_devuelto from detalle_ventas d where d.venta_id = v.id;
  `);
  const body = await panel();
  // 2.380 con IVA son 2.000 sin IVA, menos dos martillos de 400.
  expect(body.hoy).toMatchObject({ ventas: 2380, ganancia: 1200, cantidad: 1 });
  expect(body.dias[29]).toMatchObject({ ventas: 2380, ganancia: 1200 });
  expect(body.productos).toEqual([{ nombre: 'Martillo', unidad: 'unidad', cantidad: 2, ventas: 2380, ganancia: 1200 }]);
  expect(body.mediosPago).toMatchObject({ efectivo: 2380, tarjeta: 0 });
  expect(body.ventasSinCosto).toBe(0);
});

it('reparte un pago mixto entre tarjeta y efectivo, y juntos suman las ventas del mes', async () => {
  await vender('2026-12-10T15:00:00Z', martillo, 4, 1000, { medio: 'mixto' });
  await base.db.exec('update ventas set monto_tarjeta = 1000, redondeo = -4');
  expect((await panel()).mediosPago).toEqual({ efectivo: 3000, tarjeta: 1000, transferencia: 0, fiado: 0 });
  // Al devolver la mitad, cada medio baja en la misma proporción.
  await base.db.exec('update ventas set devuelto = 2000');
  const { mediosPago, mes } = await panel();
  expect(mediosPago).toEqual({ efectivo: 1500, tarjeta: 500, transferencia: 0, fiado: 0 });
  expect(mes.ventas).toBe(2000);
});
