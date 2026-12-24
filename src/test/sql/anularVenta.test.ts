// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearBase, type Base } from './db';

let base: Base;
let clienteId: string;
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
  clienteId = await base.insertar("insert into clientes (razon_social) values ('Ana') returning id");
  productoId = await base.insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_venta_minorista) values ('1', 'Martillo', 10, 1000) returning id",
  );
});

function vender(medio: string, cliente: string | null = null) {
  return base.insertar(
    'select procesar_venta(p_items => $1::jsonb, p_medio_pago => $2, p_cliente_id => $3::uuid) as id',
    [
      JSON.stringify([{ producto_id: productoId, cantidad: 2, precio_unitario: 1000 }]),
      medio,
      cliente,
    ],
  );
}

const anular = (id: string) => base.filas('select anular_venta($1::uuid)', [id]);
const fiado = async () => (await base.filas('select id, estado, saldo_pendiente from fiados'))[0];
const stock = async () => (await base.filas('select stock::float from productos'))[0].stock;

describe('anular_venta', () => {
  it('repone el stock de una venta pagada', async () => {
    const id = await vender('efectivo');
    expect(await stock()).toBe(8);
    await anular(id);
    expect(await stock()).toBe(10);
  });

  it('anula también la deuda de una venta fiada', async () => {
    await anular(await vender('fiado', clienteId));
    expect(await fiado()).toMatchObject({ estado: 'anulado', saldo_pendiente: '0.00' });
    expect(await stock()).toBe(10);
  });

  it('con abonos no anula nada', async () => {
    const id = await vender('fiado', clienteId);
    await base.filas('select registrar_abono($1::uuid, 500)', [(await fiado()).id]);

    await expect(anular(id)).rejects.toThrow('La venta tiene abonos registrados');

    expect(await fiado()).toMatchObject({ estado: 'pendiente', saldo_pendiente: '1500.00' });
    expect(await stock()).toBe(8);
    expect((await base.filas('select estado from ventas'))[0].estado).toBe('completada');
  });

  it('no permite anular dos veces', async () => {
    const id = await vender('efectivo');
    await anular(id);
    await expect(anular(id)).rejects.toThrow('ya anulada');
    expect(await stock()).toBe(10);
  });
});
