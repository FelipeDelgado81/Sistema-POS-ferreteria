// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { consultas, reiniciar, rpc, usarRol } from './supabaseFalso';
import { createApp } from '../../../server/app';

vi.mock('@supabase/supabase-js', () => import('./supabaseFalso'));
vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, body = {}) => {
  const req = request(app)[metodo](ruta).set('Authorization', 'Bearer token');
  return metodo === 'get' ? req : req.send(body);
};

beforeEach(() => {
  reiniciar();
  vi.stubEnv('DATABASE_URL', 'postgres://prueba');
});

afterAll(() => base.db.close());

const SOLO_ADMIN = [
  ['post', '/api/ventas/v1/anular'],
  ['post', '/api/productos'],
  ['post', '/api/productos/bulk'],
  ['put', '/api/productos/p1'],
  ['delete', '/api/productos/p1'],
  ['post', '/api/productos/p1/ajuste'],
  ['post', '/api/caja/reabrir'],
  ['post', '/api/ingresos'],
  ['post', '/api/proveedores'],
  ['put', '/api/proveedores/p1'],
  ['delete', '/api/proveedores/p1'],
  ['delete', '/api/clientes/c1'],
  ['get', '/api/reportes'],
] as const;

describe('permisos por rol', () => {
  it.each(SOLO_ADMIN)('un vendedor no puede: %s %s', async (metodo, ruta) => {
    usarRol('seller');
    const res = await llamar(metodo, ruta);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Solo un administrador puede hacer esto');
    expect(rpc).not.toHaveBeenCalled();
    expect(consultas).toEqual([]);
  });

  it.each(SOLO_ADMIN)('un administrador sí pasa el permiso: %s %s', async (metodo, ruta) => {
    const res = await llamar(metodo, ruta);
    expect(res.status).not.toBe(403);
  });

  it.each(['/api/productos', '/api/ventas', '/api/clientes', '/api/proveedores', '/api/ingresos', '/api/dashboard'])(
    'un vendedor puede consultar %s',
    async (ruta) => {
      usarRol('seller');
      expect((await llamar('get', ruta)).status).toBe(200);
    },
  );

  it.each([undefined, 'otro'])('un usuario con rol %s no entra', async (rol) => {
    usarRol(rol);
    const res = await llamar('get', '/api/productos');
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Tu usuario no tiene un rol asignado');
  });
});
