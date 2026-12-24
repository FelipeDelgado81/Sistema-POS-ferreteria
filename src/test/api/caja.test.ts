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

  it('suma lo cobrado: el efectivo redondeado y cada parte de un pago mixto', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    await base.db.exec(`insert into ventas (total, medio_pago, redondeo, monto_tarjeta) values
      (662, 'efectivo', -2, 0), (1662, 'mixto', -2, 1000)`);
    const caja = await actual();
    expect(caja).toMatchObject({ ventasEfectivo: 1320, ventasTarjeta: 1000, efectivoEsperado: 1320 });
    expect(
      caja.lineas.slice(1).map((l: { tipo: string; monto: number }) => `${l.tipo} ${l.monto}`).sort(),
    ).toEqual(['venta_efectivo 660', 'venta_efectivo 660', 'venta_tarjeta 1000']);
  });

  it('resta lo devuelto a la tarjeta o de la deuda, aunque la venta sea de otro día', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    await vender(1000, 'fiado');
    await vender(3000, 'tarjeta', "now() - interval '3 days'");
    await base.db.exec(`
      insert into devoluciones (venta_id, monto, monto_otro, medio_otro) select id, 500, 500, 'tarjeta' from ventas where total = 3000;
      insert into devoluciones (venta_id, monto, monto_deuda) select id, 400, 400 from ventas where total = 1000;
    `);
    const caja = await actual();
    expect(caja).toMatchObject({ ventasTarjeta: -500, ventasFiado: 600, ventasEfectivo: 0, efectivoEsperado: 0 });
    expect(caja.lineas.filter((l: { tipo: string }) => l.tipo === 'devolucion').map((l: { monto: number }) => l.monto).sort())
      .toEqual([400, 500]);

    // El cierre se guarda aunque el neto con tarjeta sea negativo.
    expect((await llamar('post', '/caja/cerrar', { efectivoFisico: 0 })).status).toBe(200);
    await base.db.exec("insert into devoluciones (venta_id, monto, monto_deuda, fecha) select id, 1, 1, now() + interval '1 minute' from ventas where total = 1000");
    expect((await actual()).ventasFiado).toBe(600);
  });

  it('muestra los abonos con tarjeta o transferencia, sin sumarlos al efectivo ni a las ventas', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    await base.db.exec(`
      truncate clientes cascade;
      insert into clientes (razon_social) values ('Eva');
      insert into ventas (cliente_id, total, medio_pago, fecha) select id, 1000, 'fiado', now() - interval '3 days' from clientes;
      insert into fiados (venta_id, cliente_id, saldo_pendiente) select v.id, v.cliente_id, 600 from ventas v;
      insert into fiados (venta_id, cliente_id, saldo_pendiente) select v.id, v.cliente_id, 400 from ventas v;
      select registrar_abono_cliente((select id from clientes), 700, null, 'Ana', 'transferencia');
      select registrar_abono_cliente((select id from clientes), 100, null, 'Ana', 'tarjeta');
      select registrar_abono_cliente((select id from clientes), 50, null, 'Ana', 'efectivo');
    `);
    const caja = await actual();
    expect(caja).toMatchObject({
      ventasTransferencia: 0, abonosTransferencia: 700, ventasTarjeta: 0, abonosTarjeta: 100, efectivoEsperado: 50,
    });
    // Un pago que cubrió dos deudas es una sola transferencia en el banco.
    expect(caja.lineas.filter((l: { tipo: string }) => l.tipo.startsWith('abono'))).toEqual(
      expect.arrayContaining([
        { hora: expect.any(String), tipo: 'abono_transferencia', descripcion: 'Abono fiado - Eva', monto: 700, usuario: 'Ana' },
        { hora: expect.any(String), tipo: 'abono_tarjeta', descripcion: 'Abono fiado - Eva', monto: 100, usuario: 'Ana' },
      ]),
    );

    // Corregirlo antes del cierre lo saca; después, el cierre no cambia.
    await base.filas("select corregir_abono((select pago_id from abonos_fiados where medio_pago = 'tarjeta'), 0, 'tarjeta')");
    expect((await actual()).abonosTarjeta).toBe(0);
    await llamar('post', '/caja/cerrar', { efectivoFisico: 50 });
    await base.filas("select corregir_abono((select distinct pago_id from abonos_fiados where medio_pago = 'transferencia'), 300, 'transferencia')");
    expect((await actual()).abonosTransferencia).toBe(700);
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

  it.each([
    ['/caja/abrir', { fondoInicial: 100_000_000 }],
    ['/caja/movimiento', { tipo: 'ingreso', monto: 100_000_000 }],
    ['/caja/movimiento', { tipo: 'retiro', monto: 100_000_000 }],
    ['/caja/cerrar', { efectivoFisico: 100_000_000 }],
  ])('rechaza un monto que solo puede ser un error: %s con %j', async (ruta, body) => {
    if (ruta !== '/caja/abrir') await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    const res = await llamar('post', ruta, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('El monto no puede pasar de $99.999.999. Revisa si sobra un cero');
  });

  it('se puede cerrar aunque los montos sumen más de lo que cabía antes', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    await base.db.exec(`
      insert into movimientos_caja (caja_id, tipo, monto) select id, 'ingreso', 9999999999 from caja_diaria, generate_series(1, 2);
      insert into ventas (total, medio_pago) select 9999999999, m from unnest(array['efectivo', 'tarjeta', 'transferencia']) m, generate_series(1, 2);
    `);
    expect((await llamar('post', '/caja/cerrar', { efectivoFisico: 0 })).status).toBe(200);
  });

  it('guarda quién la abrió y quién la cerró', async () => {
    const abierta = await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    expect(abierta.body.lineas[0]).toMatchObject({ tipo: 'apertura', usuario: 'Ana' });
    expect(abierta.body.cerradaPor).toBeNull();
    expect((await llamar('post', '/caja/cerrar', { efectivoFisico: 0 })).body.cerradaPor).toBe('Ana');

    await usarRol('admin');
    expect((await llamar('post', '/caja/reabrir')).body.cerradaPor).toBeNull();
  });

  it('la descripción de un movimiento tiene un largo máximo', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    const res = await llamar('post', '/caja/movimiento', { tipo: 'retiro', monto: 1, descripcion: 'x'.repeat(501) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('El texto es muy largo: el máximo es de 500 letras');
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

  it('un cierre no cambia si después se anula una de sus ventas', async () => {
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    await vender(10, 'efectivo');
    await llamar('post', '/caja/cerrar', { efectivoFisico: 10 });
    await base.db.exec(`
      insert into devoluciones (venta_id, fecha) select id, now() + interval '1 minute' from ventas;
      update ventas set estado = 'anulada';
    `);
    expect(await actual()).toMatchObject({ ventasEfectivo: 10, efectivoEsperado: 10, diferencia: 0 });
  });

  describe('una caja que quedó abierta otro día', () => {
    beforeEach(async () => {
      await llamar('post', '/caja/abrir', { fondoInicial: 1000 });
      await vender(500, 'efectivo');
      await base.db.exec(`
        update caja_diaria set fecha = '2026-05-20', created_at = '2026-05-20T13:00:00Z';
        update ventas set fecha = '2026-05-20T15:00:00Z';
      `);
    });

    it('se avisa y hay que cerrarla antes de abrir la de hoy', async () => {
      expect(await actual()).toBeNull();
      const { body } = await llamar('get', '/caja/pendiente');
      expect(body).toMatchObject({ fecha: '2026-05-20', efectivoEsperado: 1500 });

      const res = await llamar('post', '/caja/abrir', { fondoInicial: 0 });
      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Primero cierra la caja del 20-05-2026, que quedó abierta');

      const cerrada = await llamar('post', '/caja/cerrar', { cajaId: body.id, efectivoFisico: 1400 });
      expect(cerrada.body).toMatchObject({ fecha: '2026-05-20', estado: 'cerrada', diferencia: -100 });
      expect((await llamar('get', '/caja/pendiente')).body).toBeNull();
      expect((await llamar('post', '/caja/abrir', { fondoInicial: 0 })).status).toBe(201);
    });

    it('al cerrarla no suma las ventas de los días siguientes', async () => {
      await vender(70, 'efectivo');
      const { body } = await llamar('get', '/caja/pendiente');
      expect(body.ventasEfectivo).toBe(500);
    });
  });

  it('un administrador ve los cierres anteriores y su detalle', async () => {
    await base.db.exec(`
      insert into caja_diaria (fecha, estado, efectivo_esperado, efectivo_fisico, diferencia, ventas_efectivo, created_at, closed_at) values
        ('2026-05-20', 'cerrada', 500, 450, -50, 500, '2026-05-20T13:00:00Z', '2026-05-20T23:00:00Z'),
        ('2026-05-21', 'cerrada', 0, 0, 0, 0, '2026-05-21T13:00:00Z', '2026-05-21T23:00:00Z');
    `);
    await vender(500, 'efectivo', "'2026-05-20T15:00:00Z'");
    await llamar('post', '/caja/abrir', { fondoInicial: 0 });
    expect((await llamar('get', '/caja/historial')).status).toBe(403);

    await usarRol('admin');
    const { body } = await llamar('get', '/caja/historial');
    expect(body.map((c: { fecha: string }) => c.fecha)).toEqual(['2026-05-21', '2026-05-20']);
    expect(body[1]).toMatchObject({ ventasEfectivo: 500, efectivoEsperado: 500, efectivoFisico: 450, diferencia: -50 });

    const detalle = await llamar('get', `/caja/${body[1].id}`);
    expect(detalle.body.lineas.map((l: { tipo: string }) => l.tipo)).toEqual(['apertura', 'venta_efectivo']);
  });
});
