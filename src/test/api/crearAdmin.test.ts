// @vitest-environment node
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, USUARIO_ID } from './sesionPrueba';
import { createApp } from '../../../server/app';
import { guardarAdmin } from '../../../server/lib/usuarios';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const entrar = (usuario: string, password: string) => request(app).post('/api/sesion').send({ usuario, password });

beforeEach(reiniciar);
afterAll(() => base.db.close());

it('crea un administrador que puede entrar', async () => {
  expect(await guardarAdmin('Felipe', 'Felipe D.', 'martillo-azul')).toBe('creado');
  expect((await entrar('felipe', 'martillo-azul')).body).toMatchObject({ nombre: 'Felipe D.', rol: 'admin' });
});

it('si el usuario ya existe, le devuelve el acceso y cierra sus sesiones', async () => {
  await base.filas("update usuarios set rol = 'seller', activo = false where id = $1", [USUARIO_ID]);
  expect(await guardarAdmin('ana', 'Ana', 'martillo-azul')).toBe('actualizado');
  expect((await request(app).get('/api/sesion').set('Cookie', COOKIE)).status).toBe(401);
  expect((await entrar('ana', 'martillo-azul')).body).toMatchObject({ id: USUARIO_ID, rol: 'admin' });
});

it('rechaza una contraseña corta', async () => {
  await expect(guardarAdmin('felipe', 'Felipe', 'corta')).rejects.toThrow('al menos 8 caracteres');
});
