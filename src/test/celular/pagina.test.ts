// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import pagina, { Resumen } from '../../../celular/pagina';
import type { ResumenCelular } from '../../../server/lib/resumen';

const CLAVE = 'abcd-efgh-jkmn-pqrs';
const datos: ResumenCelular = {
  actualizado: '2026-12-23T18:00:00.000Z',
  hoy: { ventas: 119000, ganancia: 30000, cantidad: 4, variacion: 12 },
  mes: { ventas: 1190000, ganancia: 250000, cantidad: 40, variacion: null },
  dias: [
    { fecha: '2026-12-22', ventas: 88000, ganancia: 21000 },
    { fecha: '2026-12-23', ventas: 119000, ganancia: 30000 },
  ],
  bajoStock: 3,
};

// Cloudflare guarda los datos en un objeto aparte; aquí basta un Map.
let env: Parameters<typeof pagina.fetch>[1];
const publicar = (secretos = { CLAVE_DUENO: CLAVE, CLAVE_ENVIO: 'clave-del-computador' }) => {
  const guardado = new Map<string, unknown>();
  const objeto = new Resumen(
    {
      storage: {
        get: async (k: string) => guardado.get(k) as never,
        put: async (k: string, v: unknown) => void guardado.set(k, v),
      },
    },
    secretos,
  );
  env = { ...secretos, RESUMEN: { idFromName: () => 'id', get: () => objeto } };
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T18:05:00Z') });
  publicar();
});
afterEach(() => vi.useRealTimers());

const pedir = (ruta: string, init?: RequestInit) => pagina.fetch(new Request(`https://x.workers.dev${ruta}`, init), env);
const enviar = (cuerpo: string = JSON.stringify(datos), clave = 'clave-del-computador') =>
  pedir('/resumen', { method: 'PUT', body: cuerpo, headers: { Authorization: `Bearer ${clave}` } });
const entrar = (clave = CLAVE) => pedir('/entrar', { method: 'POST', body: new URLSearchParams({ clave }) });
const abrir = async (cookie = '') => (await pedir('/', { headers: { Cookie: cookie } })).text();
const cookieDe = (res: Response) => res.headers.get('Set-Cookie')!.split(';')[0];

it('sin clave solo muestra el ingreso, sin ninguna cifra', async () => {
  await enviar();
  const html = await abrir();
  expect(html).toContain('type="password"');
  expect(html).not.toContain('119.000');
});

it('con la clave muestra las cifras y la hora en que llegaron', async () => {
  await enviar();
  const res = await entrar();
  expect(res.status).toBe(303);
  expect(res.headers.get('Set-Cookie')).toMatch(/HttpOnly; Secure; SameSite=Strict/);
  const html = await abrir(cookieDe(res));
  for (const texto of ['$119.000', '$30.000', '$1.190.000', '12% más', '15:00', '3 productos']) {
    expect(html).toContain(texto);
  }
});

it('rechaza una clave mala, sin dejar afuera al dueño por muchos intentos ajenos', async () => {
  for (let i = 0; i < 30; i++) expect((await entrar('mala')).status).toBe(401);
  expect((await entrar()).status).toBe(303);
});

it('deja de leer un ingreso enorme', async () => {
  let leidos = 0;
  const body = new ReadableStream({
    pull(c) {
      leidos += 1;
      if (leidos > 1000) c.close();
      else c.enqueue(new Uint8Array(1000));
    },
  });
  const res = await pedir('/entrar', { method: 'POST', body, duplex: 'half' } as RequestInit);
  expect(res.status).toBe(413);
  expect(leidos).toBeLessThan(10);
});

it('no acepta una entrada vencida ni inventada', async () => {
  await enviar();
  const cookie = cookieDe(await entrar());
  expect(await abrir(cookie.replace(/\d{13}/, '9999999999999'))).not.toContain('119.000');
  vi.setSystemTime(new Date('2027-04-01T12:00:00Z'));
  expect(await abrir(cookie)).not.toContain('119.000');
});

it('solo el computador de la ferretería puede enviar cifras', async () => {
  expect((await enviar(JSON.stringify(datos), 'otra')).status).toBe(401);
  expect(await abrir(cookieDe(await entrar()))).toContain('Todavía no llega');
});

it('guarda solo las cifras que muestra, y rechaza lo que no es un resumen', async () => {
  expect((await enviar('no es json')).status).toBe(400);
  expect((await enviar(JSON.stringify({ ...datos, hoy: { ventas: '<script>' } }))).status).toBe(400);
  expect((await enviar(JSON.stringify({ ...datos, dias: [{ fecha: '<b>', ventas: 1, ganancia: 1 }] }))).status).toBe(400);
  expect((await enviar(JSON.stringify(datos))).status).toBe(204);
});

it('si el computador está apagado desde ayer, no llama hoy a esas cifras', async () => {
  await enviar();
  const cookie = cookieDe(await entrar());
  expect(await abrir(cookie)).toContain('<h2>Hoy</h2>');
  vi.setSystemTime(new Date('2026-12-24T15:00:00Z'));
  const html = await abrir(cookie);
  expect(html).not.toContain('<h2>Hoy</h2>');
  expect(html).toContain('<h2>Miércoles 23 de diciembre</h2>');
});

it('no se guarda en el teléfono ni aparece en buscadores', async () => {
  const res = await pedir('/');
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
});

it('sin claves configuradas no deja entrar', async () => {
  publicar({ CLAVE_DUENO: '', CLAVE_ENVIO: '' });
  expect((await entrar('')).status).toBe(503);
});
