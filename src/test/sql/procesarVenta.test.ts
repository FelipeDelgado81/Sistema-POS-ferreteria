// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearBase, type Base } from './db';

const USUARIO = '11111111-1111-1111-1111-111111111111';
let base: Base;
let productoId: string;

beforeAll(async () => {
  base = await crearBase();
}, 30000);

afterAll(async () => {
  await base?.db.close();
});

beforeEach(async () => {
  await base.db.exec('truncate ventas, fiados, clientes, productos, caja_diaria cascade');
  await base.db.exec('insert into caja_diaria default values');
  productoId = await base.insertar(
    `insert into productos (codigo_barra, nombre, stock, precio_venta_minorista, precio_venta_mayorista)
     values ('1', 'Martillo', 10, 1000, 900) returning id`,
  );
});

function vender(tipoPrecio: string | null, totalEsperado: number | null = null, item = {}) {
  return base.insertar(
    `select procesar_venta(
       p_items => $1::jsonb, p_medio_pago => 'efectivo', p_tipo_precio => $2,
       p_total_esperado => $3::numeric, p_usuario_id => '${USUARIO}', p_usuario_nombre => 'Ana'
     ) as id`,
    [JSON.stringify([{ producto_id: productoId, cantidad: 2, ...item }]), tipoPrecio, totalEsperado],
  );
}

const ventas = () => base.filas('select total, usuario_id, usuario_nombre from ventas');

describe('procesar_venta', () => {
  it.each([
    ['minorista', '2000.00'],
    ['mayorista', '1800.00'],
  ])('con precio %s cobra el valor del producto', async (tipo, total) => {
    await vender(tipo);
    expect((await ventas())[0].total).toBe(total);
  });

  it('ignora un precio enviado en el item', async () => {
    await vender('minorista', null, { precio_unitario: 1 });
    expect((await ventas())[0].total).toBe('2000.00');
    expect((await base.filas('select precio_unitario from detalle_ventas'))[0].precio_unitario).toBe('1000.00');
  });

  it('guarda al vendedor', async () => {
    await vender('minorista');
    expect((await ventas())[0]).toMatchObject({ usuario_id: USUARIO, usuario_nombre: 'Ana' });
  });

  it.each(['otro', null])('rechaza el tipo de precio %s', async (tipo) => {
    await expect(vender(tipo)).rejects.toThrow('Tipo de precio inválido');
  });

  it('si el precio cambió desde que se mostró, no vende', async () => {
    await vender('minorista', 2000);
    await base.db.exec('update productos set precio_venta_minorista = 1200');
    await expect(vender('minorista', 2000)).rejects.toThrow('Los precios cambiaron');
    expect(await ventas()).toHaveLength(1);
    expect((await base.filas('select stock from productos'))[0].stock).toBe(8);
  });

  it('rechaza un fiado sin cliente', async () => {
    await expect(
      base.filas("select procesar_venta(p_items => $1::jsonb, p_medio_pago => 'fiado')", [
        JSON.stringify([{ producto_id: productoId, cantidad: 1 }]),
      ]),
    ).rejects.toThrow('Una venta fiada necesita un cliente');
    expect(await ventas()).toHaveLength(0);
  });

  it.each([
    ['sin caja', 'truncate caja_diaria cascade'],
    ['con la caja cerrada', "update caja_diaria set estado = 'cerrada'"],
    ['con la caja de otro día', 'update caja_diaria set fecha = fecha - 1'],
  ])('no vende %s', async (_caso, sql) => {
    await base.db.exec(sql);
    await expect(vender('minorista')).rejects.toThrow('No hay una caja abierta hoy');
    expect((await base.filas('select stock from productos'))[0].stock).toBe(10);
  });

  it('la caja nueva usa el día de Chile', async () => {
    const [{ igual }] = await base.filas(
      "select fecha = (now() at time zone 'America/Santiago')::date as igual from caja_diaria",
    );
    expect(igual).toBe(true);
    const [{ valor }] = await base.filas(
      "select pg_get_expr(adbin, adrelid) as valor from pg_attrdef where adrelid = 'caja_diaria'::regclass and pg_get_expr(adbin, adrelid) ~* 'santiago'",
    );
    expect(valor).toBeTruthy();
  });

  it('al anular guarda quién lo hizo', async () => {
    const id = await vender('minorista');
    await base.filas(`select anular_venta($1::uuid, 'Error', '${USUARIO}', 'Ana')`, [id]);
    expect(await base.filas('select motivo, usuario_id, usuario_nombre from devoluciones')).toEqual([
      { motivo: 'Error', usuario_id: USUARIO, usuario_nombre: 'Ana' },
    ]);
  });
});
