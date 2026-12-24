// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { enviarResumen, resumenCelular } from '../../../server/lib/resumen';
import type { Panel } from '../../../server/lib/panel';

const periodo = { ventas: 1000, ganancia: 200, cantidad: 1, variacion: null };
const panel: Panel = {
  hoy: periodo,
  mes: periodo,
  dias: [{ fecha: '2026-12-23', ventas: 1000, ganancia: 200 }],
  mediosPago: { efectivo: 500, tarjeta: 0, transferencia: 0, fiado: 77123 },
  productos: [{ nombre: 'Martillo', unidad: 'unidad', cantidad: 1, ventas: 1000, ganancia: 200 }],
  ventasSinCosto: 0,
  fiados: { total: 88123, clientes: 2, atrasado: 99123 },
  inventario: { valor: 66123, sinCosto: 0, bajoStock: 2, porContar: 0, porReponer: [] },
};
const ahora = new Date('2026-12-23T18:00:00Z');

afterEach(() => vi.unstubAllGlobals());

it('al celular solo van totales de ventas y ganancia: nada de fiados', () => {
  const resumen = resumenCelular(panel, ahora);
  expect(resumen).toEqual({
    actualizado: '2026-12-23T18:00:00.000Z', hoy: periodo, mes: periodo, dias: panel.dias, bajoStock: 2,
  });
  expect(JSON.stringify(resumen)).not.toMatch(/77123|88123|99123|66123|fiado|Martillo/);
});

it('lo envía a la página con su clave', async () => {
  const red = vi.fn(async (_url: URL, _init: RequestInit) => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', red);
  const resumen = resumenCelular(panel, ahora);
  await enviarResumen(resumen, 'https://x.workers.dev', 'secreta');
  const [url, init] = red.mock.calls[0];
  expect(String(url)).toBe('https://x.workers.dev/resumen');
  expect(init).toMatchObject({ method: 'PUT', headers: { Authorization: 'Bearer secreta' } });
  expect(JSON.parse(init.body as string)).toEqual(resumen);
});

it('avisa si la página lo rechaza, y no envía la clave sin cifrar', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }));
  const resumen = resumenCelular(panel, ahora);
  await expect(enviarResumen(resumen, 'https://x.workers.dev', 'mala')).rejects.toThrow('401');
  await expect(enviarResumen(resumen, 'http://x.workers.dev', 'secreta')).rejects.toThrow('https');
});
