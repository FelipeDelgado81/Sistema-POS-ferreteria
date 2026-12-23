import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { consultas, reiniciar, responderTabla, usarRol } from './supabaseFalso';
import { createApp } from '../../../server/app';

vi.mock('@supabase/supabase-js', () => import('./supabaseFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post', ruta: string) =>
  request(app)[metodo](ruta).set('Authorization', 'Bearer token');
const llamadas = (tabla: string) => consultas.filter((c) => c.tabla === tabla).flatMap((c) => c.llamadas);

const cerrada = {
  id: 'c1',
  fondo_inicial: 0,
  estado: 'cerrada',
  created_at: '2026-12-23T12:00:00Z',
  closed_at: '2026-12-23T22:00:00Z',
};

beforeEach(() => {
  reiniciar();
  // 23:30 del 23 de diciembre en Chile; en UTC ya es 24.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T02:30:00Z') });
});
afterEach(() => vi.useRealTimers());

describe('/api/caja', () => {
  it('de noche busca la caja del día de Chile', async () => {
    await llamar('get', '/api/caja/actual');
    expect(llamadas('caja_diaria')).toContainEqual(['eq', 'fecha', '2026-12-23']);
  });

  it('una caja cerrada no suma ventas posteriores al cierre', async () => {
    responderTabla('caja_diaria', () => [cerrada]);
    await llamar('get', '/api/caja/actual');
    expect(llamadas('ventas')).toContainEqual(['lte', 'fecha', cerrada.closed_at]);
  });

  it('un vendedor no puede reabrir la caja', async () => {
    usarRol('seller');
    expect((await llamar('post', '/api/caja/reabrir')).status).toBe(403);
  });

  it('un administrador reabre la caja cerrada de hoy', async () => {
    responderTabla('caja_diaria', (ll) =>
      ll.some(([m]) => m === 'update') ? { ...cerrada, estado: 'abierta', closed_at: null } : [cerrada],
    );
    const res = await llamar('post', '/api/caja/reabrir');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'abierta', cerradaAt: null });
    expect(llamadas('caja_diaria')).toContainEqual([
      'update',
      { estado: 'abierta', efectivo_fisico: null, diferencia: null, closed_at: null },
    ]);
  });

  it('no reabre una caja que ya está abierta', async () => {
    responderTabla('caja_diaria', () => [{ ...cerrada, estado: 'abierta', closed_at: null }]);
    expect((await llamar('post', '/api/caja/reabrir')).status).toBe(409);
  });
});
