// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearBase, leer, type Base } from './db';

let base: Base;
let clienteId: string;
let productoId: string;

beforeAll(async () => {
  base = await crearBase();
}, 30000);
afterAll(() => base?.db.close());

beforeEach(async () => {
  await base.db.exec('truncate ventas, fiados, clientes, productos, caja_diaria cascade');
  await base.db.exec('insert into caja_diaria default values');
  clienteId = await base.insertar("insert into clientes (razon_social) values ('Ana') returning id");
  productoId = await base.insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_venta_minorista) values ('1', 'Cable', 10, 1662) returning id",
  );
});

const vender = (medio: string, extra: { recibido?: number; tarjeta?: number } = {}) =>
  base.insertar(
    `select procesar_venta(p_items => $1::jsonb, p_medio_pago => $2, p_cliente_id => $3::uuid,
       p_monto_recibido => $4::numeric, p_monto_tarjeta => $5::numeric, p_total_esperado => 1662) as id`,
    [
      JSON.stringify([{ producto_id: productoId, cantidad: 1 }]),
      medio,
      medio === 'fiado' ? clienteId : null,
      extra.recibido ?? null,
      extra.tarjeta ?? null,
    ],
  );
const venta = async () =>
  (await base.filas(
    'select total::int, redondeo::int, pago_efectivo::int as efectivo, pago_tarjeta::int as tarjeta, vuelto::int from ventas',
  ))[0];

it.each([
  [0, 0], [3, 0], [660, 660], [661, 660], [665, 660], [666, 670], [669, 670],
])('$%s en efectivo se paga con $%s', async (monto, pagado) => {
  expect((await base.filas('select redondear_efectivo($1::numeric)::int as r', [monto]))[0].r).toBe(pagado);
});

describe('redondeo al vender', () => {
  it('en efectivo cobra a la decena y calcula el vuelto con eso, sin cambiar el total', async () => {
    await vender('efectivo', { recibido: 2000 });
    expect(await venta()).toEqual({ total: 1662, redondeo: -2, efectivo: 1660, tarjeta: 0, vuelto: 340 });
  });

  it.each([['tarjeta', 1662], ['transferencia', 0], ['fiado', 0]])('con %s no redondea', async (medio, tarjeta) => {
    await vender(medio);
    expect(await venta()).toEqual({ total: 1662, redondeo: 0, efectivo: 0, tarjeta, vuelto: null });
  });

  it('si no alcanza el efectivo, no vende', async () => {
    await expect(vender('efectivo', { recibido: 1650 })).rejects.toThrow('El efectivo recibido no alcanza');
  });
});

describe('pago mixto', () => {
  it('redondea solo la parte en efectivo', async () => {
    await vender('mixto', { tarjeta: 1000, recibido: 700 });
    expect(await venta()).toEqual({ total: 1662, redondeo: -2, efectivo: 660, tarjeta: 1000, vuelto: 40 });
  });

  it('si la tarjeta cubre los pesos sueltos, no hay redondeo', async () => {
    await vender('mixto', { tarjeta: 1162 });
    expect(await venta()).toMatchObject({ redondeo: 0, efectivo: 500, tarjeta: 1162 });
  });

  it.each([undefined, 0, -5, 1662, 2000, 1000.5])('rechaza %s con tarjeta', async (tarjeta) => {
    await expect(vender('mixto', { tarjeta })).rejects.toThrow('una parte con tarjeta y otra en efectivo');
    expect(await base.contar('ventas')).toBe(0);
  });

  it('no deja una parte en efectivo que se redondea a cero', async () => {
    await expect(vender('mixto', { tarjeta: 1658 })).rejects.toThrow('una parte con tarjeta y otra en efectivo');
  });

  it('al anular la de otro día, devuelve solo lo pagado en efectivo', async () => {
    const id = await vender('mixto', { tarjeta: 1000 });
    await base.db.exec(`
      update ventas set fecha = fecha - interval '1 day';
      update caja_diaria set fecha = fecha - 1, estado = 'cerrada';
      insert into caja_diaria default values;
    `);
    await base.filas('select anular_venta($1::uuid)', [id]);
    expect(await base.filas('select tipo, monto::int from movimientos_caja')).toEqual([{ tipo: 'retiro', monto: 660 }]);
  });
});

describe('abono en efectivo', () => {
  const abonar = async (monto: number, medio = 'efectivo') =>
    base.filas('select registrar_abono((select id from fiados), $1::numeric, p_medio_pago => $2)', [monto, medio]);
  const fiado = async () => (await base.filas('select estado, saldo_pendiente::int as saldo from fiados'))[0];

  it('con el saldo redondeado hacia abajo, la deuda queda pagada', async () => {
    await vender('fiado');
    await abonar(1660);
    expect(await fiado()).toEqual({ estado: 'pagado', saldo: 0 });
    expect(await base.filas('select monto::int from movimientos_caja')).toEqual([{ monto: 1660 }]);
  });

  it('acepta el saldo redondeado hacia arriba, y no más', async () => {
    await base.db.exec('update productos set precio_venta_minorista = 1662');
    await vender('fiado');
    await base.db.exec('update fiados set saldo_pendiente = 668');
    await expect(abonar(680)).rejects.toThrow('supera el saldo');
    await expect(abonar(670, 'transferencia')).rejects.toThrow('supera el saldo');
    await abonar(670);
    expect(await fiado()).toEqual({ estado: 'pagado', saldo: 0 });
  });

  it('con transferencia no perdona los pesos que faltan', async () => {
    await vender('fiado');
    await abonar(1660, 'transferencia');
    expect(await fiado()).toEqual({ estado: 'pendiente', saldo: 2 });
  });
});

it('las ventas que ya existían conservan lo que se pagó, sin redondeo', async () => {
  const db = (await crearBase('src/test/sql/esquema-0002.sql')).db;
  const { readdirSync } = await import('node:fs');
  const migraciones = readdirSync('db/migrations').filter((a) => a > '0003').sort();
  for (const m of migraciones.filter((a) => a < '0014')) await db.exec(leer(`db/migrations/${m}`));
  await db.exec("insert into ventas (total, medio_pago) values (1662, 'efectivo'), (500, 'tarjeta')");
  for (const m of migraciones.filter((a) => a >= '0014')) await db.exec(leer(`db/migrations/${m}`));
  expect(
    (await db.query('select pago_efectivo::int as e, pago_tarjeta::int as t, redondeo::int as r from ventas order by total desc')).rows,
  ).toEqual([{ e: 1662, t: 0, r: 0 }, { e: 0, t: 500, r: 0 }]);
  await db.close();
}, 30000);
