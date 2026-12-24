// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { consultas, reiniciar } from './supabaseFalso';
import { createApp } from '../../../server/app';

vi.mock('@supabase/supabase-js', () => import('./supabaseFalso'));
vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, body?: object) => {
  const req = request(app)[metodo](`/api${ruta}`).set('Authorization', 'Bearer token');
  return body ? req.send(body) : req;
};
const NO_EXISTE = '00000000-0000-0000-0000-000000000000';
const acme = { razonSocial: 'Acme', rut: '76.123.456-9', contacto: 'Eva', telefono: '9 1234', email: 'eva@acme.cl' };
const crear = async (cambios = {}) => (await llamar('post', '/proveedores', { ...acme, ...cambios })).body;

beforeEach(async () => {
  reiniciar();
  vi.stubEnv('DATABASE_URL', 'postgres://prueba');
  await base.db.exec('truncate proveedores, compras cascade');
});

afterAll(() => base.db.close());

it('GET /api/categorias entrega las categorías ordenadas', async () => {
  const { body } = await llamar('get', '/categorias');
  expect(body.map((c: { name: string }) => c.name)).toEqual([
    'Construcción', 'Eléctrico', 'Herramientas', 'Pintura', 'Plomería',
  ]);
  expect(body[0]).toEqual({ id: expect.any(String), name: 'Construcción' });
  expect(consultas).toEqual([]);
});

describe('/api/proveedores', () => {
  it('crea un proveedor y lo devuelve', async () => {
    const res = await llamar('post', '/proveedores', acme);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ...acme, id: expect.any(String), createdAt: expect.any(String) });
    expect((await llamar('get', `/proveedores/${res.body.id}`)).body).toEqual(res.body);
  });

  it('limpia los espacios y acepta solo la razón social', async () => {
    const { id } = (await llamar('post', '/proveedores', { razonSocial: ' Solo ' })).body;
    expect((await llamar('get', `/proveedores/${id}`)).body).toMatchObject({ razonSocial: 'Solo', rut: '', email: '' });
  });

  it('exige la razón social', async () => {
    const res = await llamar('post', '/proveedores', { ...acme, razonSocial: ' ' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('La razón social es obligatoria');
  });

  it('lista por orden alfabético', async () => {
    await crear({ razonSocial: 'Zeta' });
    await crear();
    const { body } = await llamar('get', '/proveedores');
    expect(body.map((p: { razonSocial: string }) => p.razonSocial)).toEqual(['Acme', 'Zeta']);
  });

  it('edita un proveedor', async () => {
    const { id } = await crear();
    const res = await llamar('put', `/proveedores/${id}`, { ...acme, telefono: '' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, razonSocial: 'Acme', telefono: '' });
  });

  it('al borrarlo conserva sus compras', async () => {
    const { id } = await crear();
    await base.filas('insert into compras (proveedor_id) values ($1)', [id]);
    expect((await llamar('delete', `/proveedores/${id}`)).body).toEqual({ success: true });
    expect(await base.filas('select proveedor_id from compras')).toEqual([{ proveedor_id: null }]);
  });

  it.each(['get', 'put', 'delete'] as const)('%s de uno que no existe da 404', async (metodo) => {
    const res = await llamar(metodo, `/proveedores/${NO_EXISTE}`, metodo === 'put' ? acme : undefined);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Proveedor no encontrado');
  });
});
