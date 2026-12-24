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

  it.each(['minorista', 'mayorista'])('no vende un producto sin precio %s', async (tipo) => {
    await base.db.exec(`update productos set precio_venta_${tipo} = 0`);
    await expect(vender(tipo)).rejects.toThrow(`"Martillo" no tiene precio ${tipo}`);
    expect(await ventas()).toHaveLength(0);
    expect((await base.filas('select stock::float from productos'))[0].stock).toBe(10);
  });

  it('ignora un precio enviado en el item', async () => {
    await vender('minorista', null, { precio_unitario: 1 });
    expect((await ventas())[0].total).toBe('2000.00');
    expect((await base.filas('select precio_unitario from detalle_ventas'))[0].precio_unitario).toBe('1000.00');
  });

  it.each([
    [1.5, '1485.00', 8.5],
    // 1138,5: el medio peso sube, igual que en la pantalla.
    [1.15, '1139.00', 8.85],
  ])('vende %s metros y redondea al peso', async (cantidad, total, stock) => {
    await base.db.exec("update productos set unidad = 'metro', precio_venta_minorista = 990");
    await vender('minorista', Number(total), { cantidad });
    expect((await ventas())[0].total).toBe(total);
    expect(await base.filas('select cantidad::float, total from detalle_ventas')).toEqual([{ cantidad, total }]);
    expect((await base.filas('select stock::float from productos'))[0].stock).toBe(stock);
  });

  it('no vende media unidad de un producto que se cuenta', async () => {
    await expect(vender('minorista', null, { cantidad: 1.5 })).rejects.toThrow(
      '"Martillo" se maneja en unidades enteras',
    );
  });

  it.each([
    ['percent', 12.5, '1748.00'],
    ['fixed', 300, '1698.00'],
    ['fixed', 5000, '0.00'],
  ])('aplica el descuento %s de %s y cobra pesos enteros', async (tipo, valor, total) => {
    await base.db.exec('update productos set precio_venta_minorista = 999');
    await base.filas(
      `select procesar_venta(p_items => $1::jsonb, p_medio_pago => 'efectivo',
         p_descuento_tipo => $2, p_descuento_valor => $3::numeric)`,
      [JSON.stringify([{ producto_id: productoId, cantidad: 2 }]), tipo, valor],
    );
    expect((await ventas())[0].total).toBe(total);
  });

  it('no deja una deuda de cero pesos', async () => {
    const cliente = await base.insertar("insert into clientes (razon_social) values ('Eva') returning id");
    await expect(
      base.filas(
        `select procesar_venta(p_items => $1::jsonb, p_medio_pago => 'fiado', p_cliente_id => $2::uuid,
           p_descuento_tipo => 'percent', p_descuento_valor => 100)`,
        [JSON.stringify([{ producto_id: productoId, cantidad: 1 }]), cliente],
      ),
    ).rejects.toThrow('No hay nada que fiar: el total es cero');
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
    expect((await base.filas('select stock::float from productos'))[0].stock).toBe(8);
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
    expect((await base.filas('select stock::float from productos'))[0].stock).toBe(10);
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
