// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, usarRol } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, body = {}) => {
  const req = request(app)[metodo](ruta).set('Cookie', COOKIE);
  return metodo === 'get' ? req : req.send(body);
};

beforeEach(async () => {
  await reiniciar();
});

afterAll(() => base.db.close());

const SOLO_ADMIN = [
  ['post', '/api/ventas/v1/anular'],
  ['post', '/api/ventas/v1/devolver'],
  ['post', '/api/ventas/v1/devolver/calcular'],
  ['post', '/api/productos'],
  ['post', '/api/productos/bulk'],
  ['put', '/api/productos/p1'],
  ['delete', '/api/productos/p1'],
  ['post', '/api/productos/p1/ajuste'],
  ['post', '/api/caja/reabrir'],
  ['post', '/api/fiados/abonos/a1/corregir'],
  ['post', '/api/ingresos'],
  ['post', '/api/proveedores'],
  ['put', '/api/proveedores/p1'],
  ['delete', '/api/proveedores/p1'],
  ['put', '/api/clientes/c1'],
  ['delete', '/api/clientes/c1'],
  ['get', '/api/reportes'],
  ['get', '/api/panel'],
  ['get', '/api/usuarios'],
  ['get', '/api/respaldo'],
  ['post', '/api/boletas/b1/nota-credito'],
  ['put', '/api/impresora'],
  ['get', '/api/impresora/disponibles'],
  ['post', '/api/impresora/vista-previa'],
  ['post', '/api/impresora/prueba'],
  ['post', '/api/boletas/b1/emitir-de-nuevo'],
  ['post', '/api/usuarios'],
  ['put', '/api/usuarios/u1'],
] as const;

describe('permisos por rol', () => {
  it.each(SOLO_ADMIN)('un vendedor no puede: %s %s', async (metodo, ruta) => {
    await usarRol('seller');
    const res = await llamar(metodo, ruta);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Solo un administrador puede hacer esto');
  });

  it.each(SOLO_ADMIN)('un administrador sí pasa el permiso: %s %s', async (metodo, ruta) => {
    const res = await llamar(metodo, ruta);
    expect(res.status).not.toBe(403);
  });

  it.each(['/api/productos', '/api/ventas', '/api/clientes', '/api/proveedores', '/api/ingresos', '/api/dashboard', '/api/cotizaciones'])(
    'un vendedor puede consultar %s',
    async (ruta) => {
      await usarRol('seller');
      expect((await llamar('get', ruta)).status).toBe(200);
    },
  );
});
