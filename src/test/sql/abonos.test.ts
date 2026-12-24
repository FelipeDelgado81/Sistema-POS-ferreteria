// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearBase, leer, type Base } from './db';

let base: Base;
let clienteId: string;

beforeAll(async () => {
  base = await crearBase();
}, 30000);
afterAll(() => base?.db.close());

beforeEach(async () => {
  await base.db.exec('truncate ventas, fiados, clientes, productos, caja_diaria cascade; insert into caja_diaria default values');
  clienteId = await base.insertar("insert into clientes (razon_social) values ('Eva') returning id");
});

// `hace`: cuántos días tiene la deuda.
const fiar = (total: number, hace = 0) =>
  base.insertar(
    `with v as (
       insert into ventas (cliente_id, total, medio_pago, fecha) values ($1, $2, 'fiado', now() - $3 * interval '1 day') returning id, fecha
     )
     insert into fiados (venta_id, cliente_id, saldo_pendiente, fecha) select id, $1, $2, fecha from v returning id`,
    [clienteId, total, hace],
  );
const abonar = (fiadoId: string, monto: number, medio = 'efectivo') =>
  base.filas("select registrar_abono($1::uuid, $2::numeric, 'nota', 'Ana', $3)", [fiadoId, monto, medio]);
const abonarTodo = (monto: number, medio = 'efectivo') =>
  base.filas("select registrar_abono_cliente($1::uuid, $2::numeric, null, 'Ana', $3)", [clienteId, monto, medio]);
const pagoDe = async () =>
  (await base.filas<{ id: string }>('select distinct pago_id as id from abonos_fiados where anulado_at is null'))[0].id;
const corregir = async (monto: number, medio = 'efectivo', pago?: string) =>
  base.filas("select corregir_abono($1::uuid, $2::numeric, $3, 'Me equivoqué', 'Jefa')", [pago ?? (await pagoDe()), monto, medio]);

const saldos = async () =>
  (await base.filas<{ s: number }>('select saldo_pendiente::int as s from fiados order by fecha')).map((f) => f.s);
const estados = async () => (await base.filas<{ e: string }>('select estado as e from fiados order by fecha')).map((f) => f.e);
const vigentes = () =>
  base.filas('select monto::int, medio_pago as medio from abonos_fiados where anulado_at is null order by monto');
const caja = () => base.filas('select tipo, monto::int from movimientos_caja order by created_at, tipo desc');
const cerrarYPasarAAyer = () =>
  base.db.exec(`
    update caja_diaria set fecha = fecha - 1, estado = 'cerrada', closed_at = now();
    update abonos_fiados set fecha = fecha - interval '1 day';
    insert into caja_diaria default values;
  `);

describe('un pago para varios fiados', () => {
  it('paga primero la deuda más antigua y entra a la caja como un solo ingreso', async () => {
    await fiar(1000, 1);
    await fiar(500, 9);
    await abonarTodo(700);
    expect(await saldos()).toEqual([0, 800]);
    expect(await estados()).toEqual(['pagado', 'pendiente']);
    expect(await caja()).toEqual([{ tipo: 'ingreso', monto: 700 }]);
    expect(await base.filas('select count(distinct pago_id)::int as pagos, count(*)::int as partes from abonos_fiados')).toEqual([
      { pagos: 1, partes: 2 },
    ]);
  });

  it('toda la deuda en efectivo se paga redondeada, y lo abonado suma lo que se recibió', async () => {
    await fiar(3, 2);
    await fiar(1665, 1);
    await expect(abonarTodo(1680)).rejects.toThrow('supera el saldo');
    await abonarTodo(1670);
    expect(await estados()).toEqual(['pagado', 'pagado']);
    expect(await vigentes()).toEqual([{ monto: 3, medio: 'efectivo' }, { monto: 1667, medio: 'efectivo' }]);
  });

  it('con transferencia no toca la caja ni redondea', async () => {
    await fiar(1668);
    await expect(abonarTodo(1670, 'transferencia')).rejects.toThrow('supera el saldo');
    await abonarTodo(1668, 'transferencia');
    expect(await caja()).toEqual([]);
    expect(await estados()).toEqual(['pagado']);
  });

  it('sin deuda lo dice, y sin caja abierta no guarda nada', async () => {
    await expect(abonarTodo(100)).rejects.toThrow('no tiene deuda pendiente');
    await fiar(500);
    await base.db.exec("update caja_diaria set estado = 'cerrada'");
    await expect(abonarTodo(100)).rejects.toThrow('No hay una caja abierta hoy');
    expect(await saldos()).toEqual([500]);
  });
});

describe('corregir un abono', () => {
  it('cambia el monto: ajusta la deuda y la caja, y conserva el original anulado', async () => {
    const id = await fiar(1000);
    await abonar(id, 900);
    await corregir(90);
    expect(await saldos()).toEqual([910]);
    expect(await caja()).toEqual([
      { tipo: 'ingreso', monto: 900 }, { tipo: 'retiro', monto: 900 }, { tipo: 'ingreso', monto: 90 },
    ]);
    expect(
      await base.filas('select monto::int, usuario, anulado_por, anulado_motivo, notas from abonos_fiados order by registrado_at'),
    ).toEqual([
      { monto: 900, usuario: 'Ana', anulado_por: 'Jefa', anulado_motivo: 'Me equivoqué', notas: 'nota' },
      { monto: 90, usuario: 'Jefa', anulado_por: null, anulado_motivo: null, notas: 'nota' },
    ]);
  });

  it('cambia de efectivo a transferencia: sale de la caja y la deuda queda igual', async () => {
    await abonar(await fiar(1000), 400);
    await corregir(400, 'transferencia');
    expect(await saldos()).toEqual([600]);
    expect(await caja()).toEqual([{ tipo: 'ingreso', monto: 400 }, { tipo: 'retiro', monto: 400 }]);
    expect(await vigentes()).toEqual([{ monto: 400, medio: 'transferencia' }]);
  });

  it('con monto cero solo lo anula, y vuelve la deuda completa aunque se pagó redondeada', async () => {
    await abonar(await fiar(1662), 1660);
    expect(await estados()).toEqual(['pagado']);
    await corregir(0);
    expect(await saldos()).toEqual([1662]);
    expect(await estados()).toEqual(['pendiente']);
    expect(await vigentes()).toEqual([]);
  });

  it('corrige completo un pago repartido, y si es mayor sigue con las otras deudas', async () => {
    await fiar(100, 3);
    await fiar(200, 2);
    await fiar(300, 1);
    await abonarTodo(150, 'tarjeta');
    await corregir(350, 'tarjeta');
    expect(await saldos()).toEqual([0, 0, 250]);
    await expect(corregir(601, 'tarjeta')).rejects.toThrow('supera el saldo');
    expect(await saldos()).toEqual([0, 0, 250]);
  });

  it('si la caja de ese día ya se cerró, corrige la deuda y conserva la fecha sin tocar ninguna caja', async () => {
    await abonar(await fiar(1000), 900);
    await cerrarYPasarAAyer();
    await corregir(90);
    expect(await saldos()).toEqual([910]);
    expect(await caja()).toEqual([{ tipo: 'ingreso', monto: 900 }]);
    expect(await base.filas("select count(*)::int as n from abonos_fiados where fecha < now() - interval '20 hours'")).toEqual([{ n: 2 }]);
  });

  it('si la caja de hoy está cerrada, pide reabrirla, salvo que no haya efectivo', async () => {
    const id = await fiar(1000);
    await abonar(id, 100, 'tarjeta');
    await base.db.exec("update caja_diaria set estado = 'cerrada', closed_at = now()");
    await expect(corregir(100)).rejects.toThrow('La caja de hoy está cerrada');
    await corregir(200, 'tarjeta');
    expect(await saldos()).toEqual([800]);
  });

  it('no se corrige dos veces el mismo, ni uno cuya plata ya se devolvió', async () => {
    await abonar(await fiar(1000), 900);
    const pago = await pagoDe();
    await corregir(0, 'efectivo', pago);
    await expect(corregir(0, 'efectivo', pago)).rejects.toThrow('ya se corrigió');

    await base.db.exec('update fiados set saldo_pendiente = 1000');
    await base.filas("select registrar_abono((select id from fiados), 900, null, 'Ana', 'tarjeta')");
    await base.db.exec('insert into devoluciones (venta_id, monto, monto_deuda, monto_efectivo) select id, 500, 100, 400 from ventas');
    await expect(corregir(0)).rejects.toThrow('Ya se devolvió plata');
  });

  it('un abono anulado ya no impide anular la venta', async () => {
    await abonar(await fiar(1000), 900);
    await expect(base.filas('select anular_venta((select id from ventas))')).rejects.toThrow('abonos registrados');
    await corregir(0);
    await base.filas('select anular_venta((select id from ventas))');
    expect(await estados()).toEqual(['anulado']);
  });
});

it('los abonos que ya existían también se pueden anular, con su redondeo', async () => {
  const { readdirSync } = await import('node:fs');
  const db = (await crearBase('src/test/sql/esquema-0002.sql')).db;
  const migraciones = readdirSync('db/migrations').filter((a) => a > '0003').sort();
  for (const m of migraciones.filter((a) => a < '0017')) await db.exec(leer(`db/migrations/${m}`));
  await db.exec(`
    insert into caja_diaria default values;
    insert into clientes (razon_social) values ('Eva');
    insert into ventas (total, medio_pago) values (1662, 'fiado');
    insert into fiados (venta_id, cliente_id, saldo_pendiente) select v.id, c.id, 1662 from ventas v, clientes c;
    select registrar_abono((select id from fiados), 600, p_medio_pago => 'tarjeta');
    select registrar_abono((select id from fiados), 1060);
  `);
  for (const m of migraciones.filter((a) => a >= '0017')) await db.exec(leer(`db/migrations/${m}`));
  expect((await db.query('select monto::int as m, monto_deuda::int as d, registrado_at = fecha as igual from abonos_fiados order by 1')).rows)
    .toEqual([{ m: 600, d: 600, igual: true }, { m: 1060, d: 1062, igual: true }]);
  await db.close();
}, 30000);
