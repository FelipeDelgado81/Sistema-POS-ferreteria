// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, usarRol } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, body?: object) => {
  const req = request(app)[metodo](`/api${ruta}`).set('Cookie', COOKIE);
  return body ? req.send(body) : req;
};

const actual = async () => (await llamar('get', '/caja/actual')).body;
const vender = (total: number, medio: string, fecha = 'now()') =>
  base.filas(`insert into ventas (total, medio_pago, usuario_nombre, fecha) values ($1, $2, 'Ana', ${fecha})`, [total, medio]);

beforeEach(async () => {
  await reiniciar();
  await usarRol('seller');
  await base.db.exec('truncate ventas, caja_diaria cascade');
});
afterEach(() => vi.useRealTimers());
afterAll(() => base.db.close());

describe('/api/caja', () => {
  it('sin caja abierta responde null', async () => {
    expect(await actual()).toBeNull();
  });

  it('hace el recorrido del día: abrir, vender, mover efectivo y cerrar', async () => {
    const abierta = await llamar('post', '/caja/abrir', { fondoInicial: 10000 });
    expect(abierta.status).toBe(201);
    expect(abierta.body).toMatchObject({ estado: 'abierta', fondoInicial: 10000, efectivoEsperado: 10000 });
    expect(abierta.body.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Horas distintas: dos ventas en el mismo milisegundo no tienen un orden fijo.
    await base.db.exec("update caja_diaria set created_at = now() - interval '1 hour'");
    await vender(5000, 'efectivo', "now() - interval '4 minutes'");
    await vender(3000, 'tarjeta', "now() - interval '3 minutes'");
    await vender(2000, 'fiado', "now() - interval '2 minutes'");
    await vender(700, 'transferencia', "now() - interval '1 minute'");
    await llamar('post', '/caja/movimiento', { tipo: 'ingreso', monto: 1000 });
    const mov = await llamar('post', '/caja/movimiento', { tipo: 'retiro', monto: 4000, descripcion: ' Pan ' });
    expect(mov.status).toBe(201);
    expect(mov.body).toMatchObject({
      ventasEfectivo: 5000,
      ventasTarjeta: 3000,
      ventasFiado: 2000,
      ventasTransferencia: 700,
      ingresos: 1000,
      retiros: 4000,
      efectivoEsperado: 12000,
    });
    expect(mov.body.lineas.map((l: { tipo: string }) => l.tipo)).toEqual([
      'apertura', 'venta_efectivo', 'venta_tarjeta', 'venta_fiado', 'venta_transferencia', 'ingreso', 'retiro',
    ]);
    expect(mov.body.lineas.at(-1)).toMatchObject({ descripcion: 'Pan', monto: 4000, usuario: 'Ana' });

    const cerrada = await llamar('post', '/caja/cerrar', { efectivoFisico: 11500 });
    expect(cerrada.status).toBe(200);
    expect(cerrada.body).toMatchObject({ estado: 'cerrada', efectivoFisico: 11500, diferencia: -500 });
    expect(cerrada.body.cerradaAt).toEqual(expect.any(String));
    expect(
      await base.filas('select ventas_efectivo::int as v, ventas_transferencia::int as t, efectivo_esperado::int as e from caja_diaria'),
    ).toEqual([{ v: 5000, t: 700, e: 12000 }]);
  });

  it('no suma ventas anuladas, anteriores a la apertura ni posteriores al cierre', async () => {
    await vender(1, 'efectivo', "now() - interval '1 minute'");
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    await vender(10, 'efectivo');
    await vender(100, 'efectivo');
    await base.db.exec("update ventas set estado = 'anulada' where total = 100");
    await llamar('post', '/caja/cerrar', { efectivoFisico: 10 });
    await vender(1000, 'efectivo');
    expect((await actual()).ventasEfectivo).toBe(10);
  });

  it('suma todas las ventas aunque pasen de 1.000', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    await base.db.exec("insert into ventas (total, medio_pago) select 10, 'efectivo' from generate_series(1, 1500)");
    expect((await actual()).ventasEfectivo).toBe(15000);
  });

  it('no se abre dos veces el mismo día', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    const res = await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('La caja de hoy ya fue abierta');
  });

  it.each([
    ['/caja/abrir', { fondoInicial: -1 }, 400],
    ['/caja/movimiento', { tipo: 'regalo', monto: 1 }, 400],
    ['/caja/movimiento', { tipo: 'retiro', monto: 0 }, 400],
    ['/caja/movimiento', { tipo: 'retiro', monto: 1 }, 409],
    ['/caja/cerrar', { efectivoFisico: 1 }, 409],
  ])('sin caja abierta, %s con %j responde %i', async (ruta, body, estado) => {
    expect((await llamar('post', ruta, body)).status).toBe(estado);
  });

  it('de noche busca la caja del día de Chile', async () => {
    await base.db.exec("insert into caja_diaria (fecha) values ('2026-05-20')");
    // 23:30 del 20 de mayo en Chile; en UTC ya es 21.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-21T03:30:00Z') });
    expect((await actual()).fecha).toBe('2026-05-20');
  });

  it('solo un administrador reabre, y solo una caja cerrada', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 500 });
    await usarRol('admin');
    expect((await llamar('post', '/caja/reabrir')).status).toBe(409);
    await llamar('post', '/caja/cerrar', { efectivoFisico: 500 });

    await usarRol('seller');
    expect((await llamar('post', '/caja/reabrir')).status).toBe(403);
    await usarRol('admin');
    const res = await llamar('post', '/caja/reabrir');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'abierta', cerradaAt: null, efectivoFisico: null, diferencia: null });
  });
});
