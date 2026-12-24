// @vitest-environment node
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, USUARIO_ID } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));
vi.mock('../../../server/lib/claves', async (original) => {
  const real = await original<typeof import('../../../server/lib/claves')>();
  return { ...real, verificarClave: vi.fn(real.verificarClave) };
});
import { verificarClave } from '../../../server/lib/claves';

const app = createApp();
const CLAVE = 'martillo-azul-7';
const comoAdmin = (metodo: 'get' | 'post' | 'put', ruta: string, body?: object) =>
  request(app)[metodo](`/api${ruta}`).set('Cookie', COOKIE).send(body);
const entrar = (usuario: string, password: unknown) => request(app).post('/api/sesion').send({ usuario, password });
const cookieDe = (res: { headers: Record<string, unknown> }) =>
  String((res.headers['set-cookie'] as string[])[0]).split(';')[0];
const sesion = (cookie: string) => request(app).get('/api/sesion').set('Cookie', cookie);
const crear = (cambios = {}) =>
  comoAdmin('post', '/usuarios', { usuario: 'beto', nombre: 'Beto', rol: 'seller', password: CLAVE, ...cambios });

beforeEach(async () => {
  vi.mocked(verificarClave).mockClear();
  await reiniciar();
});
afterEach(() => vi.useRealTimers());
afterAll(() => base.db.close());

describe('/api/sesion', () => {
  it('entra, reconoce al usuario y sale', async () => {
    await crear();
    const res = await entrar(' Beto ', CLAVE);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: expect.any(String), usuario: 'beto', nombre: 'Beto', rol: 'seller' });

    const cookie = cookieDe(res);
    expect((await sesion(cookie)).body).toEqual(res.body);
    expect((await request(app).get('/api/productos').set('Cookie', cookie)).status).toBe(200);

    expect((await request(app).delete('/api/sesion').set('Cookie', cookie)).status).toBe(200);
    expect((await sesion(cookie)).status).toBe(401);
  });

  it('la página no puede leer la cookie, y la base no guarda ni el token ni la contraseña', async () => {
    await crear();
    const res = await entrar('beto', CLAVE);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    const guardado = JSON.stringify([await base.filas('select * from sesiones'), await base.filas('select * from usuarios')]);
    expect(guardado).not.toContain(cookieDe(res).split('=')[1]);
    expect(guardado).not.toContain(CLAVE);
  });

  it.each([
    ['contraseña equivocada', 'beto', 'otra-clave-1'],
    ['usuario que no existe', 'nadie', CLAVE],
    ['contraseña que no es texto', 'beto', { a: 1 }],
  ])('rechaza con el mismo mensaje: %s', async (_caso, usuario, password) => {
    await crear();
    const res = await entrar(usuario, password);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Usuario o contraseña incorrectos');
  });

  it('después de 5 intentos fallidos hay que esperar un minuto', async () => {
    await crear({ usuario: 'caro' });
    for (let i = 0; i < 5; i++) expect((await entrar('caro', 'mala-clave')).status).toBe(401);
    expect((await entrar('caro', CLAVE)).status).toBe(429);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61_000 });
    expect((await entrar('caro', CLAVE)).status).toBe(200);
  });

  it.each([['a'.repeat(101), CLAVE], ['beto', 'a'.repeat(201)]])('rechaza un usuario o una contraseña enormes', async (usuario, password) => {
    await crear();
    const res = await entrar(usuario, password);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Usuario o contraseña incorrectos');
    expect(verificarClave).not.toHaveBeenCalled();
  });

  it('no lee un pedido de ingreso enorme', async () => {
    expect((await entrar('beto', 'a'.repeat(20_000))).status).toBe(413);
  });

  it('si la contraseña cambia mientras alguien entra con la anterior, no entra', async () => {
    const { id } = (await crear()).body;
    vi.mocked(verificarClave).mockImplementationOnce(async () => {
      await comoAdmin('put', `/usuarios/${id}`, { nombre: 'Beto', rol: 'seller', activo: true, password: 'otra-clave-22' });
      return true;
    });
    const res = await entrar('beto', CLAVE);
    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await base.filas('select 1 from sesiones where usuario_id = $1', [id])).toEqual([]);
  });

  it.each(['', 'sesion=inventada', 'otra=1'])('con la cookie "%s" no se entra', async (cookie) => {
    const res = await sesion(cookie);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Inicia sesión para continuar');
  });

  it('una sesión vencida no sirve', async () => {
    await base.db.exec("update sesiones set expira = now() - interval '1 second'");
    expect((await sesion(COOKIE)).status).toBe(401);
  });

  it('un usuario desactivado no entra y pierde su sesión', async () => {
    const { id } = (await crear()).body;
    const cookie = cookieDe(await entrar('beto', CLAVE));
    await comoAdmin('put', `/usuarios/${id}`, { nombre: 'Beto', rol: 'seller', activo: false });
    expect((await sesion(cookie)).status).toBe(401);
    expect((await entrar('beto', CLAVE)).status).toBe(401);
  });
});

describe('/api/usuarios', () => {
  it('lista los usuarios sin su contraseña', async () => {
    const creado = await crear();
    expect(creado.status).toBe(201);
    const { body } = await comoAdmin('get', '/usuarios');
    expect(body).toEqual([
      { id: USUARIO_ID, usuario: 'ana', nombre: 'Ana', rol: 'admin', activo: true },
      { id: creado.body.id, usuario: 'beto', nombre: 'Beto', rol: 'seller', activo: true },
    ]);
  });

  it.each([
    [{ usuario: 'con espacio' }, 'El usuario no puede estar vacío ni tener espacios'],
    [{ usuario: '' }, 'El usuario no puede estar vacío ni tener espacios'],
    [{ usuario: 'a'.repeat(101) }, 'El usuario puede tener hasta 100 letras'],
    [{ password: 'a'.repeat(201) }, 'La contraseña puede tener hasta 200 caracteres'],
    [{ nombre: ' ' }, 'El nombre es obligatorio'],
    [{ rol: 'jefe' }, 'El rol debe ser administrador o vendedor'],
    [{ password: '1234567' }, 'La contraseña debe tener al menos 8 caracteres'],
    [{ usuario: 'ANA' }, 'Ya existe un usuario con ese nombre'],
  ])('rechaza %j', async (cambios, mensaje) => {
    const res = await crear(cambios);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
  });

  it('edita sin tocar la contraseña, y al cambiarla cierra las sesiones de ese usuario', async () => {
    const { id } = (await crear()).body;
    const cookie = cookieDe(await entrar('beto', CLAVE));
    const editar = (password?: string) =>
      comoAdmin('put', `/usuarios/${id}`, { nombre: 'Beto P.', rol: 'admin', activo: true, password });

    expect((await editar('')).body).toMatchObject({ nombre: 'Beto P.', rol: 'admin' });
    expect((await sesion(cookie)).body).toMatchObject({ nombre: 'Beto P.', rol: 'admin' });

    expect((await editar('otra-clave-22')).status).toBe(200);
    expect((await sesion(cookie)).status).toBe(401);
    expect((await entrar('beto', CLAVE)).status).toBe(401);
    expect((await entrar('beto', 'otra-clave-22')).status).toBe(200);
  });

  it.each([{ rol: 'seller' }, { activo: false }])(
    'un administrador no puede quitarse el acceso a sí mismo: %j',
    async (cambios) => {
      const res = await comoAdmin('put', `/usuarios/${USUARIO_ID}`, { nombre: 'Ana', rol: 'admin', activo: true, ...cambios });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('No puedes quitarte el acceso de administrador a ti mismo');
    },
  );

  it('al cambiar su propia contraseña sigue conectado', async () => {
    const res = await comoAdmin('put', `/usuarios/${USUARIO_ID}`, {
      nombre: 'Ana', rol: 'admin', activo: true, password: CLAVE,
    });
    expect(res.status).toBe(200);
    expect((await sesion(COOKIE)).status).toBe(200);
  });

  it('editar uno que no existe da 404', async () => {
    const res = await comoAdmin('put', '/usuarios/00000000-0000-0000-0000-000000000000', { nombre: 'X', rol: 'seller', activo: true });
    expect(res.status).toBe(404);
  });
});
