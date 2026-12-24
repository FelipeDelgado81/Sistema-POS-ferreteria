// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, usarRol } from './sesionPrueba';
import { createApp } from '../../../server/app';
import { createHttpError } from '../../../server/lib/http';
import { ABRIR_CAJON } from '../../../server/lib/impresora/escpos';

vi.mock('pg', () => import('./pgFalso'));
// Lo único de mentira es Windows: la prueba real corre en instalacion-windows.yml.
vi.mock('../../../server/lib/impresora/windows', () => ({ listarImpresoras: vi.fn(), enviar: vi.fn() }));
import { enviar, listarImpresoras } from '../../../server/lib/impresora/windows';

const app = createApp();
const llamar = (metodo: 'get' | 'post' | 'put', ruta: string, body?: object) =>
  request(app)[metodo](`/api/impresora${ruta}`).set('Cookie', COOKIE).send(body);

const FORMA = {
  nombre: 'Ticket', ancho: 48, alVender: true, cajon: true, sinTildes: false, encabezado: 'Ferretería Inventada', pie: 'Gracias',
};
const elegir = async (cambios: Partial<typeof FORMA> = {}) =>
  expect((await llamar('put', '', { ...FORMA, ...cambios })).status).toBe(200);

async function vender(medio = 'efectivo') {
  const producto = await base.insertar(
    "insert into productos (codigo_barra, nombre, precio_venta_minorista) values (gen_random_uuid()::text, 'Martillo', 1000) returning id",
  );
  const venta = await base.insertar(
    'insert into ventas (medio_pago, subtotal, total) values ($1, 1000, 1000) returning id', [medio],
  );
  await base.filas(
    'insert into detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, total) values ($1, $2, 1, 1000, 1000)',
    [venta, producto],
  );
  return venta;
}
const enviado = () => vi.mocked(enviar).mock.calls.map(([, datos]) => datos);

beforeEach(async () => {
  vi.resetAllMocks();
  await reiniciar();
  await base.db.exec('truncate productos, ventas, impresora cascade; insert into impresora default values');
});
afterAll(() => base.db.close());

describe('sin impresora elegida, como viene de fábrica', () => {
  it('vender no imprime, y no es un error', async () => {
    expect((await llamar('get', '')).body).toMatchObject({ nombre: null, ancho: 48 });
    expect((await llamar('post', `/ventas/${await vender()}`)).status).toBe(200);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('pedir una copia o abrir el cajón explica qué falta', async () => {
    for (const [ruta, body] of [['/cajon', {}], [`/ventas/${await vender()}`, { copia: true }], ['/prueba', {}]] as const) {
      const res = await llamar('post', ruta, body);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch('Falta elegir la impresora');
    }
  });
});

describe('con impresora', () => {
  beforeEach(() => elegir());

  it('una venta en efectivo abre el cajón antes de imprimir el ticket', async () => {
    expect((await llamar('post', `/ventas/${await vender()}`)).status).toBe(200);
    expect(enviar).toHaveBeenCalledWith('Ticket', expect.any(Buffer));
    const [datos] = enviado();
    expect(datos.indexOf(ABRIR_CAJON)).toBe(0);
    expect(datos.includes('NO ES BOLETA')).toBe(true);
    expect(datos.includes('Martillo')).toBe(true);
  });

  it('con tarjeta imprime sin abrir el cajón', async () => {
    await llamar('post', `/ventas/${await vender('tarjeta')}`);
    expect(enviado()[0].includes('Martillo')).toBe(true);
    expect(enviado()[0].includes(ABRIR_CAJON)).toBe(false);
  });

  it('sin imprimir al vender, el efectivo igual abre el cajón', async () => {
    await elegir({ alVender: false });
    await llamar('post', `/ventas/${await vender()}`);
    await llamar('post', `/ventas/${await vender('tarjeta')}`);
    expect(enviado()).toEqual([ABRIR_CAJON]);
  });

  it('volver a imprimir una venta de hace rato no abre el cajón', async () => {
    const id = await vender();
    await base.filas("update ventas set fecha = now() - interval '11 minutes'");
    expect((await llamar('post', `/ventas/${id}`)).status).toBe(200);
    expect(enviado()[0].includes('Martillo')).toBe(true);
    expect(enviado()[0].includes(ABRIR_CAJON)).toBe(false);
  });

  it('una copia dice que lo es y no abre el cajón', async () => {
    await elegir({ alVender: false });
    await llamar('post', `/ventas/${await vender()}`, { copia: true });
    expect(enviado()[0].includes('COPIA')).toBe(true);
    expect(enviado()[0].includes(ABRIR_CAJON)).toBe(false);
  });

  it('un vendedor puede abrir el cajón, y queda anotado quién fue', async () => {
    const registro = vi.spyOn(console, 'log').mockImplementation(() => {});
    await usarRol('seller');
    expect((await llamar('post', '/cajon')).status).toBe(200);
    expect(enviado()).toEqual([ABRIR_CAJON]);
    expect(registro).toHaveBeenCalledWith(expect.stringContaining('Ana abrió el cajón'));
  });

  it('si no hay cajón, no se intenta abrir', async () => {
    await elegir({ cajon: false });
    await llamar('post', `/ventas/${await vender()}`);
    expect(enviado()[0].includes(ABRIR_CAJON)).toBe(false);
    expect((await llamar('post', '/cajon')).status).toBe(409);
  });

  it('si la impresora falla, dice por qué', async () => {
    vi.mocked(enviar).mockRejectedValue(createHttpError(503, 'La impresora no tiene papel'));
    const res = await llamar('post', `/ventas/${await vender()}`);
    expect([res.status, res.body.error]).toEqual([503, 'La impresora no tiene papel']);
  });

  it('una venta que no existe responde 404', async () => {
    expect((await llamar('post', '/ventas/00000000-0000-0000-0000-000000000000', { copia: true })).status).toBe(404);
  });

  it('la hoja de prueba usa lo guardado e intenta el cajón', async () => {
    expect((await llamar('post', '/prueba')).status).toBe(200);
    expect(enviado()[0].indexOf(ABRIR_CAJON)).toBe(0);
    expect(enviado()[0].includes('PRUEBA')).toBe(true);
  });
});

describe('configuración', () => {
  it('se puede volver a dejar sin impresora', async () => {
    await elegir();
    await elegir({ nombre: '' });
    expect((await llamar('get', '')).body.nombre).toBeNull();
  });

  it.each([{ ancho: 40 }, { encabezado: ' ' }, { encabezado: 'x'.repeat(501) }, { alVender: 'si' }])('rechaza %o', async (cambios) => {
    expect((await llamar('put', '', { ...FORMA, ...cambios })).status).toBe(400);
  });

  it('la vista previa muestra lo que se está escribiendo, sin guardarlo ni imprimir', async () => {
    const res = await llamar('post', '/vista-previa', { ...FORMA, ancho: 32, encabezado: 'Otro nombre' });
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ texto: 'Otro nombre', grande: true, centro: true });
    expect((await llamar('get', '')).body.encabezado).toBe('Ferretería ASR');
    expect(enviar).not.toHaveBeenCalled();
  });

  it('lista las impresoras de Windows', async () => {
    vi.mocked(listarImpresoras).mockResolvedValue(['Ticket', 'PDF']);
    expect((await llamar('get', '/disponibles')).body).toEqual(['Ticket', 'PDF']);
  });
});
