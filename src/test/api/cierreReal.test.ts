// @vitest-environment node
// Dos cosas a la vez en la caja: solo se puede probar con un PostgreSQL de verdad, porque el de
// las demás pruebas tiene una sola conexión. Se activa igual que respaldoReal.test.ts.
import { setTimeout as esperar } from 'node:timers/promises';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { actualizarEsquema } from '../../../server/lib/esquema';

const { PRUEBA_PG } = process.env;
const NOMBRE = `prueba_cierre_${process.pid}`;
const CLAVE = 'clave-de-prueba-1';

describe.skipIf(!PRUEBA_PG)('cerrar la caja con PostgreSQL real', () => {
  let admin: pg.Client;
  let base: pg.Client;
  let cajero: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: PRUEBA_PG });
    await admin.connect();
    await admin.query(`create database ${NOMBRE}`);
    const url = new URL(PRUEBA_PG!);
    url.pathname = NOMBRE;
    vi.stubEnv('DATABASE_URL', url.href);
    base = new pg.Client({ connectionString: url.href });
    await base.connect();
    await actualizarEsquema(base);

    const { createApp } = await import('../../../server/app');
    const { guardarAdmin } = await import('../../../server/lib/usuarios');
    await guardarAdmin('ana', 'Ana', CLAVE);
    cajero = request.agent(createApp());
    expect((await cajero.post('/api/sesion').send({ usuario: 'ana', password: CLAVE })).status).toBe(200);
  }, 30_000);
  beforeEach(async () => {
    await base.query('truncate ventas, caja_diaria cascade; insert into caja_diaria (fondo_inicial) values (0)');
  });
  afterAll(async () => {
    await base.end();
    await admin.query(`drop database ${NOMBRE} with (force)`);
    await admin.end();
  });

  it('cuenta la venta que estaba terminando', async () => {
    await base.query('begin');
    await base.query('select 1 from caja_diaria for share');
    const cierre = cajero.post('/api/caja/cerrar').send({ efectivoFisico: 500 }).then((res) => res);
    await esperar(300);
    await base.query("insert into ventas (total, medio_pago, fecha) values (500, 'efectivo', clock_timestamp())");
    await base.query('commit');

    expect((await cierre).body).toMatchObject({ estado: 'cerrada', ventasEfectivo: 500, diferencia: 0 });
    const { rows } = await base.query('select efectivo_esperado::int as esperado from caja_diaria');
    expect(rows).toEqual([{ esperado: 500 }]);
  });

  it('dos cierres a la vez: vale el primero', async () => {
    const cierres = await Promise.all([100, 200].map((efectivoFisico) => cajero.post('/api/caja/cerrar').send({ efectivoFisico })));
    expect(cierres.map((c) => c.status).sort()).toEqual([200, 409]);
    const { rows } = await base.query('select efectivo_fisico::int as contado from caja_diaria');
    expect(rows[0].contado).toBe(cierres.find((c) => c.status === 200)!.body.efectivoFisico);
  });
});
