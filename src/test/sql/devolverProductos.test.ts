// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearBase, type Base } from './db';

let base: Base;
let clienteId: string;
let martillo: string;
let cable: string;

beforeAll(async () => {
  base = await crearBase();
}, 30000);
afterAll(() => base?.db.close());

const producto = (nombre: string, precio: number, unidad = 'unidad') =>
  base.insertar(
    `insert into productos (codigo_barra, nombre, stock, precio_venta_minorista, unidad)
     values ($1, $1, 10, $2, $3) returning id`,
    [nombre, precio, unidad],
  );

beforeEach(async () => {
  await base.db.exec('truncate ventas, fiados, clientes, productos, caja_diaria cascade');
  await base.db.exec('insert into caja_diaria default values');
  clienteId = await base.insertar("insert into clientes (razon_social) values ('Ana') returning id");
  martillo = await producto('Martillo', 1000);
  cable = await producto('Cable', 334, 'metro');
});

const vender = (medio: string, items: [string, number][], extra: { tarjeta?: number; descuento?: number } = {}) =>
  base.insertar(
    `select procesar_venta(p_items => $1::jsonb, p_medio_pago => $2, p_cliente_id => $3::uuid,
       p_monto_tarjeta => $4::numeric, p_descuento_tipo => 'fixed', p_descuento_valor => $5::numeric) as id`,
    [
      JSON.stringify(items.map(([producto_id, cantidad]) => ({ producto_id, cantidad }))),
      medio,
      medio === 'fiado' ? clienteId : null,
      extra.tarjeta ?? null,
      extra.descuento ?? 0,
    ],
  );

async function devolver(ventaId: string, productoId: string, cantidad: number, medio = 'efectivo') {
  const [{ id }] = await base.filas<{ id: string }>(
    'select id from detalle_ventas where venta_id = $1 and producto_id = $2', [ventaId, productoId],
  );
  await base.filas(
    `select devolver_productos($1::uuid, $2::jsonb, $3, p_motivo => 'Fallado', p_usuario_nombre => 'Ana')`,
    [ventaId, JSON.stringify([{ detalle_id: id, cantidad }]), medio],
  );
}

const devoluciones = () =>
  base.filas(
    `select monto::int, monto_efectivo::int as efectivo, monto_otro::int as otro, medio_otro as medio, monto_deuda::int as deuda
     from devoluciones order by fecha, monto`,
  );
const stock = async (id: string) =>
  (await base.filas<{ s: number }>('select stock::float as s from productos where id = $1', [id]))[0].s;
const retiros = async () =>
  (await base.filas<{ m: number }>("select monto::int as m from movimientos_caja where tipo = 'retiro' order by created_at")).map((r) => r.m);
const fiado = async () => (await base.filas('select estado, saldo_pendiente::int as saldo from fiados'))[0];
const abonar = (monto: number, medio = 'efectivo') =>
  base.filas('select registrar_abono((select id from fiados), $1::numeric, p_medio_pago => $2)', [monto, medio]);

describe('devolver_productos', () => {
  it('devuelve una parte: repone el stock, saca el efectivo de la caja y deja anotado quién fue', async () => {
    const id = await vender('efectivo', [[martillo, 3], [cable, 2]]);
    await devolver(id, martillo, 1);

    expect(await stock(martillo)).toBe(8);
    expect(await stock(cable)).toBe(8);
    expect(await devoluciones()).toEqual([{ monto: 1000, efectivo: 1000, otro: 0, medio: null, deuda: 0 }]);
    expect(await base.filas('select tipo, monto::int, descripcion, usuario from movimientos_caja')).toEqual([
      { tipo: 'retiro', monto: 1000, descripcion: `Devolución de la venta #${id.slice(0, 8)}`, usuario: 'Ana' },
    ]);
    expect(await base.filas('select estado, total::int, devuelto::int from ventas')).toEqual([
      { estado: 'completada', total: 3668, devuelto: 1000 },
    ]);
    expect(await base.filas('select motivo, usuario_nombre from devoluciones')).toEqual([
      { motivo: 'Fallado', usuario_nombre: 'Ana' },
    ]);
    expect(await base.filas('select cantidad::int, total::int from detalle_devoluciones')).toEqual([{ cantidad: 1, total: 1000 }]);
  });

  it('en dos veces devuelve en total lo mismo que se pagó, con el redondeo', async () => {
    // 2 m × $334 = $668, que se pagaron con $670.
    const id = await vender('efectivo', [[cable, 2]]);
    await devolver(id, cable, 1);
    await devolver(id, cable, 1);
    expect(await retiros()).toEqual([330, 340]);
    expect(await stock(cable)).toBe(10);
  });

  it('descuenta la parte del descuento que le toca al producto', async () => {
    const id = await vender('tarjeta', [[martillo, 3]], { descuento: 1000 });
    for (let i = 0; i < 3; i++) await devolver(id, martillo, 1, 'tarjeta');
    const montos = (await devoluciones()).map((d) => d.monto as number);
    expect(montos.reduce((a, b) => a + b)).toBe(2000);
    expect(Math.min(...montos)).toBeGreaterThanOrEqual(666);
    expect(Math.max(...montos)).toBeLessThanOrEqual(667);
  });

  it('a la tarjeta devuelve el monto exacto y no toca la caja', async () => {
    const id = await vender('tarjeta', [[cable, 2]]);
    await devolver(id, cable, 1, 'tarjeta');
    expect(await devoluciones()).toEqual([{ monto: 334, efectivo: 0, otro: 334, medio: 'tarjeta', deuda: 0 }]);
    expect(await retiros()).toEqual([]);
  });

  it('una venta con tarjeta también se puede devolver en efectivo', async () => {
    const id = await vender('tarjeta', [[cable, 2]]);
    await devolver(id, cable, 1);
    expect(await retiros()).toEqual([330]);
  });

  it('en un pago mixto, a la tarjeta vuelve como máximo lo que se pagó con ella', async () => {
    // $2.334: $1.500 con tarjeta y $834 en efectivo, que se pagaron con $830.
    const id = await vender('mixto', [[martillo, 2], [cable, 1]], { tarjeta: 1500 });
    await devolver(id, martillo, 1, 'tarjeta');
    await devolver(id, martillo, 1, 'tarjeta');
    await devolver(id, cable, 1, 'tarjeta');
    const filas = await devoluciones();
    expect(filas.reduce((s, d) => s + (d.otro as number), 0)).toBe(1500);
    expect((await retiros()).reduce((a, b) => a + b)).toBe(830);
  });

  describe('fiado', () => {
    it('baja la deuda, sin mover la caja', async () => {
      const id = await vender('fiado', [[martillo, 2]]);
      await devolver(id, martillo, 1);
      expect(await fiado()).toEqual({ estado: 'pendiente', saldo: 1000 });
      expect(await devoluciones()).toEqual([{ monto: 1000, efectivo: 0, otro: 0, medio: null, deuda: 1000 }]);
      expect(await retiros()).toEqual([]);
    });

    it('con abonos, primero baja la deuda y entrega solo lo que sobra', async () => {
      const id = await vender('fiado', [[martillo, 2]]);
      await abonar(1500);
      await devolver(id, martillo, 1);
      expect(await fiado()).toEqual({ estado: 'pagado', saldo: 0 });
      expect(await devoluciones()).toEqual([{ monto: 1000, efectivo: 500, otro: 0, medio: null, deuda: 500 }]);
    });

    it('si se devuelve todo, la deuda queda anulada', async () => {
      const id = await vender('fiado', [[martillo, 2]]);
      await devolver(id, martillo, 2);
      expect(await fiado()).toEqual({ estado: 'anulado', saldo: 0 });
    });

    it('lo abonado con transferencia se puede devolver por transferencia, hasta ese monto', async () => {
      const id = await vender('fiado', [[martillo, 2]]);
      await abonar(300, 'transferencia');
      await abonar(1700);
      await devolver(id, martillo, 1, 'transferencia');
      expect(await devoluciones()).toEqual([{ monto: 1000, efectivo: 700, otro: 300, medio: 'transferencia', deuda: 0 }]);
    });
  });

  it('en lo que se vende por metro acepta decimales', async () => {
    const id = await vender('efectivo', [[cable, 2.5]]);
    await devolver(id, cable, 0.5);
    expect(await stock(cable)).toBe(8);
  });

  describe('rechaza sin cambiar nada', () => {
    it.each([
      ['más de lo vendido', 4, 'Solo quedan 3 de "Martillo" por devolver'],
      ['media unidad', 0.5, '"Martillo" se maneja en unidades enteras'],
      ['cero', 0, 'La cantidad debe ser mayor a cero'],
    ])('%s', async (_caso, cantidad, mensaje) => {
      const id = await vender('efectivo', [[martillo, 3]]);
      await expect(devolver(id, martillo, cantidad)).rejects.toThrow(mensaje);
      expect(await stock(martillo)).toBe(7);
      expect(await base.contar('devoluciones')).toBe(0);
    });

    it('más de lo que queda después de otra devolución', async () => {
      const id = await vender('efectivo', [[martillo, 3]]);
      await devolver(id, martillo, 2);
      await expect(devolver(id, martillo, 2)).rejects.toThrow('Solo quedan 1 de "Martillo" por devolver');
    });

    it('la misma línea repetida para pasarse', async () => {
      const id = await vender('efectivo', [[martillo, 3]]);
      const [{ id: detalle }] = await base.filas<{ id: string }>('select id from detalle_ventas');
      const items = JSON.stringify([{ detalle_id: detalle, cantidad: 2 }, { detalle_id: detalle, cantidad: 2 }]);
      await expect(base.filas('select devolver_productos($1::uuid, $2::jsonb)', [id, items])).rejects.toThrow('Solo quedan 3');
    });

    it('un producto de otra venta', async () => {
      const id = await vender('efectivo', [[martillo, 1]]);
      const otra = await vender('efectivo', [[cable, 1]]);
      const [{ id: detalle }] = await base.filas<{ id: string }>('select id from detalle_ventas where venta_id = $1', [otra]);
      await expect(
        base.filas('select devolver_productos($1::uuid, $2::jsonb)', [id, JSON.stringify([{ detalle_id: detalle, cantidad: 1 }])]),
      ).rejects.toThrow('no es de esta venta');
    });

    it('una venta anulada', async () => {
      const id = await vender('efectivo', [[martillo, 1]]);
      await base.filas('select anular_venta($1::uuid)', [id]);
      await expect(devolver(id, martillo, 1)).rejects.toThrow('Venta no encontrada o ya anulada');
      expect(await stock(martillo)).toBe(10);
    });

    it('entregar efectivo sin la caja de hoy abierta', async () => {
      const id = await vender('efectivo', [[martillo, 1]]);
      await base.db.exec("update caja_diaria set estado = 'cerrada'");
      await expect(devolver(id, martillo, 1)).rejects.toThrow('la caja de hoy tiene que estar abierta');
      expect(await stock(martillo)).toBe(9);
    });
  });

  it('una venta con devoluciones ya no se anula: se devuelve lo que queda', async () => {
    const id = await vender('efectivo', [[martillo, 2]]);
    await devolver(id, martillo, 1);
    await expect(base.filas('select anular_venta($1::uuid)', [id])).rejects.toThrow('ya tiene devoluciones');
    expect(await stock(martillo)).toBe(9);
  });
});
