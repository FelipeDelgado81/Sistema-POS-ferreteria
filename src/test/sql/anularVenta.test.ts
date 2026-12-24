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

describe('devolver el efectivo de una venta', () => {
  const retiros = () => base.filas("select monto::int, descripcion, usuario, c.fecha = (now() at time zone 'America/Santiago')::date as hoy from movimientos_caja m join caja_diaria c on c.id = m.caja_id where tipo = 'retiro'");
  // Deja la venta en la caja de ayer, ya cerrada, y abre la de hoy.
  const pasarUnDia = async () => {
    await base.db.exec(`
      update ventas set fecha = fecha - interval '1 day';
      update caja_diaria set fecha = fecha - 1, estado = 'cerrada', closed_at = now() - interval '8 hours';
      insert into caja_diaria default values;
    `);
  };

  it('de otro día, la descuenta de la caja de hoy', async () => {
    const id = await vender('efectivo');
    await pasarUnDia();
    await base.filas("select anular_venta($1::uuid, p_usuario_nombre => 'Ana')", [id]);
    expect(await retiros()).toEqual([
      { monto: 2000, descripcion: `Devolución de la venta #${id.slice(0, 8)}`, usuario: 'Ana', hoy: true },
    ]);
  });

  it('del mismo día, no registra un retiro: la venta ya deja de sumar', async () => {
    await anular(await vender('efectivo'));
    expect(await retiros()).toEqual([]);
  });

  it.each(['tarjeta', 'transferencia'])('de otro día con %s, no toca el efectivo', async (medio) => {
    const id = await vender(medio);
    await pasarUnDia();
    await anular(id);
    expect(await retiros()).toEqual([]);
  });

  it('si no se entregó plata, solo anula', async () => {
    const id = await vender('efectivo');
    await pasarUnDia();
    await base.filas('select anular_venta($1::uuid, p_devolver_efectivo => false)', [id]);
    expect(await retiros()).toEqual([]);
    expect(await stock()).toBe(10);
  });

  it.each([
    ['cerrada', "update caja_diaria set estado = 'cerrada'"],
    ['sin abrir', 'delete from caja_diaria'],
  ])('con la caja %s no anula nada', async (_caso, sql) => {
    const id = await vender('efectivo');
    await base.db.exec(sql);
    await expect(anular(id)).rejects.toThrow('la caja de hoy tiene que estar abierta');
    expect(await stock()).toBe(8);
  });
});
