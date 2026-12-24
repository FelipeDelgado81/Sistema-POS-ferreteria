// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryTokenCache, loadCertificateFromPkcs12, parseCaf } from 'dte-sdk';
import { crearBoleta } from '../../../server/lib/boleta/documento';
import { siiDirecto } from '../../../server/lib/boleta/sii';
import type { Sii } from '../../../server/lib/boleta/cola';
import { certificadoPrueba, CLAVE, configPrueba, foliosPrueba, RUT_EMPRESA } from './boletaPrueba';
import { crearSiiFalso } from './siiFalso';

const certificado = loadCertificateFromPkcs12(certificadoPrueba(), CLAVE);
const caf = parseCaf(foliosPrueba(1, 100));
const ahora = new Date('2026-12-24T15:00:00Z');
const boleta = (folio = 1, precio = 900) =>
  crearBoleta({
    folio, caf, certificado, config: configPrueba, ahora,
    venta: {
      fecha: ahora, medioPago: 'efectivo', descuento: 0, total: precio, cliente: null,
      items: [{ nombre: 'Cañería', unidad: 'metro', cantidad: 1, precio }],
    },
  });

let falso: Awaited<ReturnType<typeof crearSiiFalso>>;
let sii: Sii;
const conectar = (direccion: string) =>
  siiDirecto({ direccion, certificado, rutEmpresa: RUT_EMPRESA, sesiones: createMemoryTokenCache() });

beforeEach(async () => {
  falso = await crearSiiFalso();
  sii = conectar(falso.direccion);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await falso.cerrar();
});

describe('conexión directa', () => {
  it('entra con el certificado, envía la boleta y la aceptan', async () => {
    const xml = boleta();
    const envio = await sii.enviar(xml);
    expect(falso.recibidos).toEqual([xml]);
    expect(await sii.consultar(envio)).toEqual({ estado: 'aceptada' });
  });

  it('entra una sola vez para varias boletas', async () => {
    await sii.enviar(boleta(1));
    await sii.enviar(boleta(2));
    expect(falso.tokens()).toBe(1);
  });

  it('si la entrada venció, vuelve a entrar sola', async () => {
    await sii.enviar(boleta(1));
    falso.fallar('token vencido');
    await sii.enviar(boleta(2));
    expect(falso.boletas.size).toBe(2);
  });

  it('cuenta por qué la rechazaron', async () => {
    falso.fallar('rechazar');
    expect(await sii.consultar(await sii.enviar(boleta()))).toEqual({
      estado: 'rechazada', detalle: 'Firma del documento inválida',
    });
  });

  it('un envío repetido sale rechazado', async () => {
    await sii.enviar(boleta());
    expect(await sii.consultar(await sii.enviar(boleta()))).toEqual({
      estado: 'rechazada', detalle: 'Envío repetido rechazado',
    });
  });

  it('sabe si el SII ya tiene la boleta', async () => {
    expect(await sii.buscar(boleta(1, 900))).toBe('no');
    await sii.enviar(boleta(1, 900));
    expect(await sii.buscar(boleta(1, 900))).toBe('recibida');
    expect(await sii.buscar(boleta(1, 1000))).toBe('distinta');
  });
});

describe('fallas', () => {
  it.each([
    ['cortar al recibir', 'Sin conexión con el SII'],
    ['error 500', 'El SII respondió con un error (500)'],
    ['texto raro', 'El SII dio una respuesta que no se entiende'],
  ] as const)('%s', async (falla, mensaje) => {
    falso.fallar(falla);
    await expect(sii.enviar(boleta())).rejects.toThrow(mensaje);
    // Quien reintenta es la fila, no la conexión: si no, una caída la dejaría esperando.
    expect(falso.recibidos.length).toBeLessThanOrEqual(1);
  });

  it('sin nadie al otro lado', async () => {
    await falso.cerrar();
    await expect(sii.enviar(boleta())).rejects.toThrow('Sin conexión con el SII');
    falso = await crearSiiFalso();
  });
});

describe('todavía no se conecta con el SII real', () => {
  it.each(['https://api.sii.cl', 'https://apicert.sii.cl', 'https://127.0.0.1.sii.cl', 'http://192.168.0.5', 'nada'])(
    'rechaza %s sin salir a la red',
    (direccion) => {
      const red = vi.fn();
      vi.stubGlobal('fetch', red);
      expect(() => conectar(direccion)).toThrow('solo se puede conectar con un SII simulado');
      expect(red).not.toHaveBeenCalled();
    },
  );
});
