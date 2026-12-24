// @vitest-environment node
import { renameSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { carpetaPrueba, CLAVE } from './boletaPrueba';
import { COOKIE, reiniciar, usarRol } from './sesionPrueba';
import { createApp } from '../../../server/app';
import { programarBoletas } from '../../../server/lib/boleta/programar';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post', ruta: string, body?: object) =>
  request(app)[metodo](`/api/boletas${ruta}`).set('Cookie', COOKIE).send(body);

const activar = (carpeta = carpetaPrueba()) => {
  vi.stubEnv('BOLETA_CARPETA', carpeta);
  vi.stubEnv('BOLETA_CLAVE', CLAVE);
};

async function vender() {
  const producto = await base.insertar(
    "insert into productos (codigo_barra, nombre, precio_venta_minorista) values (gen_random_uuid()::text, 'Martillo', 1000) returning id",
  );
  const venta = await base.insertar("insert into ventas (medio_pago, subtotal, total) values ('efectivo', 1000, 1000) returning id");
  await base.filas(
    'insert into detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, total) values ($1, $2, 1, 1000, 1000)',
    [venta, producto],
  );
  return venta;
}
const estados = async () => (await base.filas('select estado from boletas')).map((b) => b.estado);

beforeEach(async () => {
  vi.stubEnv('BOLETA_CARPETA', '');
  vi.stubEnv('BOLETA_CLAVE', '');
  await reiniciar();
  await base.db.exec('truncate productos, ventas cascade');
});

afterEach(() => vi.useRealTimers());
afterAll(() => base.db.close());

describe('apagada, como viene de fábrica', () => {
  it('no emite nada al encender el sistema', async () => {
    vi.useFakeTimers();
    await vender();
    expect(programarBoletas()).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await base.contar('boletas')).toBe(0);
  });

  it('no muestra avisos', async () => {
    const res = await llamar('get', '');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ activa: false, avisos: [], rechazadas: [], notas: [] });
  });
});

describe('activada', () => {
  it('emite y envía sola, y un error no la detiene', async () => {
    const errores = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const carpeta = carpetaPrueba();
    const config = path.join(carpeta, 'config.json');
    renameSync(config, `${config}.antes`);
    activar(carpeta);
    await vender();
    expect(programarBoletas()).toBe(true);
    await vi.waitFor(() => expect(errores).toHaveBeenCalledTimes(1));
    // Mientras sigue el mismo problema no se llena el registro.
    vi.advanceTimersByTime(30_000);
    await new Promise((r) => setTimeout(r, 50));
    expect(errores).toHaveBeenCalledTimes(1);

    renameSync(`${config}.antes`, config);
    vi.advanceTimersByTime(30_000);
    await vi.waitFor(async () => expect(await estados()).toEqual(['enviada']));
  });

  it('un vendedor ve los avisos, pero no puede marcar notas de crédito', async () => {
    activar();
    await usarRol('seller');
    expect((await llamar('get', '')).body).toMatchObject({ activa: true, avisos: [expect.stringContaining('Ensayo')] });
    expect((await llamar('post', '/00000000-0000-0000-0000-000000000000/nota-credito', { monto: 1 })).status).toBe(403);
  });

  it('una nota de crédito hecha deja de pedirse, hasta otra devolución', async () => {
    activar();
    const venta = await vender();
    await base.filas(
      "insert into boletas (venta_id, folio, estado, xml, emitida) values ($1, 7, 'aceptada', '<x/>', now())",
      [venta],
    );
    await base.db.exec('update ventas set devuelto = 300');
    const [nota] = (await llamar('get', '')).body.notas;
    expect(nota).toEqual({ id: expect.any(String), folio: 7, monto: 300 });

    // Alguien devolvió algo más mientras se miraba la pantalla.
    await base.db.exec('update ventas set devuelto = 500');
    expect((await llamar('post', `/${nota.id}/nota-credito`, { monto: 300 })).status).toBe(400);

    expect((await llamar('post', `/${nota.id}/nota-credito`, { monto: 500 })).status).toBe(200);
    expect((await llamar('get', '')).body.notas).toEqual([]);

    await base.db.exec('update ventas set devuelto = 600');
    expect((await llamar('get', '')).body.notas).toMatchObject([{ folio: 7, monto: 100 }]);
  });

  it('el administrador pide emitir de nuevo una rechazada', async () => {
    activar();
    await base.filas(
      "insert into boletas (venta_id, folio, estado, xml, emitida, ultimo_error) values ($1, 7, 'rechazada', '<x/>', now(), 'Firma')",
      [await vender()],
    );
    const [{ id }] = (await llamar('get', '')).body.rechazadas;
    expect((await llamar('post', `/${id}/emitir-de-nuevo`)).status).toBe(200);
    expect(await estados()).toEqual(['por_reemplazar']);
    expect((await llamar('post', `/${id}/emitir-de-nuevo`)).status).toBe(400);
  });

  it('rechaza un monto que no es número', async () => {
    activar();
    expect((await llamar('post', '/00000000-0000-0000-0000-000000000000/nota-credito', { monto: 'x' })).status).toBe(400);
  });
});
