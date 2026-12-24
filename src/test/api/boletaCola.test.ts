// @vitest-environment node
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { base } from './pgFalso';
import { avisosBoleta } from '../../../server/lib/boleta/avisos';
import { emitirDeNuevo, procesarBoletas, type Sii } from '../../../server/lib/boleta/cola';
import { crearConector } from '../../../server/lib/boleta/programar';
import { crearSiiFalso } from './siiFalso';
import { carpetaPrueba, CLAVE, foliosPrueba } from './boletaPrueba';

vi.mock('pg', () => import('./pgFalso'));

const AHORA = new Date('2026-12-24T15:00:00Z');
const enMinutos = (minutos: number) => new Date(AHORA.getTime() + minutos * 60_000);

let carpeta: string;
let productoId: string;
let sii: { [K in keyof Sii]: ReturnType<typeof vi.fn<Sii[K]>> };

const procesar = (ahora = AHORA) => procesarBoletas({ carpeta, clave: CLAVE, conectar: () => sii, ahora });
const avisos = async (ahora = AHORA) => (await avisosBoleta({ carpeta, clave: CLAVE, ahora })).avisos.join('\n');
const rechazadas = async () => (await avisosBoleta({ carpeta, clave: CLAVE, ahora: AHORA })).rechazadas;
const boletas = () => base.filas('select folio, estado, intentos from boletas order by folio nulls last, created_at');

// Las ventas tienen horas distintas para que el orden sea siempre el mismo.
let segundos = 0;
async function vender(medio = 'efectivo', cambios = '') {
  const venta = await base.insertar(
    `insert into ventas (fecha, medio_pago, subtotal, total, monto_tarjeta)
     values ($1, $2, 1000, 1000, case $2 when 'mixto' then 500 else 0 end) returning id`,
    [new Date(AHORA.getTime() - 600_000 + ++segundos * 1000), medio],
  );
  await base.filas(
    'insert into detalle_ventas (venta_id, producto_id, cantidad, precio_unitario, total) values ($1, $2, 1, 1000, 1000)',
    [venta, productoId],
  );
  if (cambios) await base.filas(`update ventas set ${cambios} where id = $1`, [venta]);
  return venta;
}

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://prueba');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  segundos = 0;
  await base.db.exec('truncate productos, ventas cascade');
  productoId = await base.insertar(
    "insert into productos (codigo_barra, nombre, precio_venta_minorista, precio_venta_mayorista) values ('1', 'Martillo', 1000, 900) returning id",
  );
  carpeta = carpetaPrueba();
  let envios = 0;
  sii = {
    enviar: vi.fn<Sii['enviar']>(async () => `envio-${++envios}`),
    consultar: vi.fn<Sii['consultar']>(async () => ({ estado: 'aceptada' })),
    buscar: vi.fn<Sii['buscar']>(async () => 'no'),
  };
});

afterAll(() => base.db.close());

describe('qué ventas llevan boleta', () => {
  it('efectivo y transferencia, en el orden en que se vendió', async () => {
    const primera = await vender('efectivo');
    const segunda = await vender('transferencia');
    await procesar();
    expect(await base.filas('select venta_id, folio, estado from boletas order by folio')).toEqual([
      { venta_id: primera, folio: 1, estado: 'enviada' },
      { venta_id: segunda, folio: 2, estado: 'enviada' },
    ]);
  });

  it('no emite dos veces la misma venta', async () => {
    await vender();
    await procesar();
    await procesar(enMinutos(10));
    expect(await base.contar('boletas')).toBe(1);
    expect(sii.enviar).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['pagada con tarjeta: vale el comprobante', 'tarjeta', ''],
    ['fiada, hasta saber cuándo corresponde', 'fiado', ''],
    ['con pago mixto, hasta saber qué corresponde', 'mixto', ''],
    ['anulada antes de emitir', 'efectivo', "estado = 'anulada'"],
    ['de total cero', 'efectivo', 'total = 0'],
    ['anterior a la activación', 'efectivo', "fecha = '2026-11-30'"],
  ])('deja fuera una venta %s', async (_caso, medio, cambios) => {
    await vender(medio, cambios);
    await procesar();
    expect(await base.contar('boletas')).toBe(0);
  });

  it('incluye las de tarjeta si así se declaró en el SII', async () => {
    carpeta = carpetaPrueba({ config: { conTarjeta: true } });
    await vender('tarjeta');
    await procesar();
    expect(await base.contar('boletas')).toBe(1);
  });
});

describe('folios', () => {
  it('sigue con el archivo siguiente al terminar uno', async () => {
    carpeta = carpetaPrueba({ folios: [foliosPrueba(50, 60), foliosPrueba(1, 1)] });
    await vender();
    await vender();
    await procesar();
    expect((await boletas()).map((b) => b.folio)).toEqual([1, 50]);
  });

  it('sin folios la venta espera, y sale al cargar más', async () => {
    carpeta = carpetaPrueba({ folios: [foliosPrueba(1, 1)] });
    await vender();
    await vender();
    await procesar();
    expect(await boletas()).toMatchObject([{ folio: 1 }, { folio: null, estado: 'por_emitir' }]);
    expect(await avisos()).toContain('No quedan folios');

    writeFileSync(path.join(carpeta, 'folios', 'nuevos.xml'), foliosPrueba(2, 200));
    await procesar(enMinutos(10));
    expect((await boletas()).map((b) => b.folio)).toEqual([1, 2]);
    expect(await avisos(enMinutos(10))).not.toContain('folios');
  });

  it('avisa cuando quedan pocos', async () => {
    carpeta = carpetaPrueba({ folios: [foliosPrueba(1, 40)] });
    await vender();
    await procesar();
    expect(await avisos()).toContain('Quedan 39 folios');
  });

  it('después de volver a un respaldo antiguo no repite folios, y lo avisa', async () => {
    await vender();
    await vender();
    await procesar();
    // El respaldo no tenía la segunda boleta, pero sí su venta.
    await base.db.exec('delete from boletas where folio = 2');
    await procesar(enMinutos(5));
    expect((await boletas()).map((b) => b.folio)).toEqual([1]);

    await vender('efectivo', "fecha = '2026-12-24T15:06:00Z'");
    await procesar(enMinutos(10));
    expect((await boletas()).map((b) => b.folio)).toEqual([1, 3]);
    expect(await avisos(enMinutos(10))).toContain('después de la N° 1');
  });

  it('se detiene si falta el registro del último folio usado', async () => {
    await vender();
    await procesar();
    carpeta = carpetaPrueba();
    await vender();
    await expect(procesar()).rejects.toThrow('ultimo-folio.json');
    expect(await base.contar('boletas')).toBe(1);
    expect(await avisos()).toContain('ultimo-folio.json');
  });

  it('se detiene si ese registro está dañado', async () => {
    writeFileSync(path.join(carpeta, 'ultimo-folio.json'), '{"fol');
    await vender();
    await expect(procesar()).rejects.toThrow('ultimo-folio.json');
  });

  it('anota el último folio antes de enviar', async () => {
    let anotado: unknown;
    sii.enviar.mockImplementation(async () => {
      anotado = JSON.parse(readFileSync(path.join(carpeta, 'ultimo-folio.json'), 'utf8')).folio;
      return 'x';
    });
    await vender();
    await procesar();
    expect(anotado).toBe(1);
  });
});

describe('lo que no se puede usar', () => {
  it.each([
    ['folios de otra empresa', { folios: [foliosPrueba(1, 9, { rut: '33333333-3' })] }, 'otra empresa'],
    ['folios que no son de boleta', { folios: [foliosPrueba(1, 9, { tipo: 33 })] }, 'no son de boleta'],
    ['folios reales, porque esto todavía es un ensayo', { folios: [foliosPrueba(1, 9, { llave: 300 })] }, 'folios reales'],
    ['configuración sin fecha de inicio', { config: { desde: 'pronto' } }, '«desde»'],
    ['la dirección del SII real', { config: { sii: 'https://api.sii.cl' } }, 'SII simulado'],
    ['configuración sin valor de la UF', { config: { valorUf: undefined } }, '«valorUf»'],
  ])('%s', async (_caso, opciones, mensaje) => {
    carpeta = carpetaPrueba(opciones);
    await vender();
    await expect(procesar()).rejects.toThrow(mensaje);
    expect(await base.contar('boletas')).toBe(0);
    expect(await avisos()).toContain(mensaje);
  });

  it('clave equivocada del certificado, sin mostrarla', async () => {
    await expect(procesarBoletas({ carpeta, clave: 'otra-clave', conectar: () => sii, ahora: AHORA })).rejects.toThrow(/clave del certificado/);
    await expect(procesarBoletas({ carpeta, clave: 'otra-clave', conectar: () => sii, ahora: AHORA })).rejects.not.toThrow(/otra-clave/);
  });
});

describe('envío', () => {
  const sinInternet = () => sii.enviar.mockRejectedValue(new Error('Sin conexión'));

  it('sin internet emite igual y guarda la boleta para después', async () => {
    sinInternet();
    await vender();
    await vender();
    await procesar();
    expect((await boletas()).map((b) => [b.folio, b.estado])).toEqual([[1, 'pendiente'], [2, 'pendiente']]);
  });

  it('un corte de internet no hace esperar por cada boleta', async () => {
    sinInternet();
    await vender();
    await vender();
    await procesar();
    expect(sii.enviar).toHaveBeenCalledTimes(1);
  });

  it('reintenta cada vez más espaciado, hasta cada 5 minutos', async () => {
    sinInternet();
    await vender();
    const esperas: number[] = [];
    let anterior = 0;
    for (let minuto = 0; minuto <= 20; minuto++) {
      const antes = sii.enviar.mock.calls.length;
      await procesar(enMinutos(minuto));
      if (sii.enviar.mock.calls.length > antes) {
        esperas.push(minuto - anterior);
        anterior = minuto;
      }
    }
    expect(esperas).toEqual([0, 1, 2, 4, 5, 5]);
  });

  it('al volver internet envía el mismo archivo, sin cambiar nada', async () => {
    sii.enviar.mockRejectedValueOnce(new Error('Sin conexión'));
    await vender();
    await procesar();
    await procesar(enMinutos(2));
    expect(sii.enviar.mock.calls[1][0]).toBe(sii.enviar.mock.calls[0][0]);
    expect(await boletas()).toEqual([{ folio: 1, estado: 'enviada', intentos: 0 }]);
  });

  it('una que siempre falla no tapa a las demás', async () => {
    sii.enviar.mockImplementation(async (xml) => {
      if (xml.includes('<Folio>1</Folio>')) throw new Error('Error del servidor');
      return 'x';
    });
    await vender();
    await vender();
    await procesar();
    await procesar(enMinutos(1.5));
    expect((await boletas()).find((b) => b.folio === 2)).toMatchObject({ estado: 'enviada' });
  });

  it('una venta que no se puede emitir no detiene a las otras, y se avisa', async () => {
    await vender('efectivo', 'total = 999');
    await vender();
    await procesar();
    expect((await boletas()).map((b) => [b.folio, b.estado])).toEqual([[1, 'enviada'], [null, 'por_emitir']]);
    expect(await avisos()).toMatch(/1 venta sin boleta.*no coincide con lo cobrado/);
  });

  it('una anulada antes de emitirse deja de esperar', async () => {
    const venta = await vender('efectivo', 'total = 999');
    await procesar();
    await base.filas("update ventas set estado = 'anulada', total = 1000 where id = $1", [venta]);
    await procesar(enMinutos(10));
    expect(await boletas()).toMatchObject([{ folio: null }]);
    expect(await avisos(enMinutos(10))).not.toContain('sin boleta');
  });
});

describe('respuesta del SII', () => {
  it('pregunta un minuto después y la deja aceptada', async () => {
    await vender();
    await procesar();
    expect(sii.consultar).not.toHaveBeenCalled();
    await procesar(enMinutos(1));
    expect(sii.consultar).toHaveBeenCalledWith('envio-1');
    expect(await boletas()).toMatchObject([{ estado: 'aceptada' }]);
    await procesar(enMinutos(30));
    expect(sii.consultar).toHaveBeenCalledTimes(1);
  });

  it('si todavía la revisa, vuelve a preguntar', async () => {
    sii.consultar.mockResolvedValueOnce({ estado: 'procesando' });
    await vender();
    await procesar();
    await procesar(enMinutos(1));
    expect(await boletas()).toMatchObject([{ estado: 'enviada' }]);
    await procesar(enMinutos(10));
    expect(await boletas()).toMatchObject([{ estado: 'aceptada' }]);
  });

  it('avisa una rechazada con su motivo y no la reenvía', async () => {
    sii.consultar.mockResolvedValue({ estado: 'rechazada', detalle: 'Firma inválida' });
    await vender();
    await procesar();
    await procesar(enMinutos(1));
    await procesar(enMinutos(30));
    expect(sii.enviar).toHaveBeenCalledTimes(1);
    expect(await rechazadas()).toEqual([{ id: expect.any(String), folio: 1, motivo: 'Firma inválida' }]);
  });
});

// Si la respuesta se corta, no se sabe si la boleta llegó. Enviarla de nuevo da «repetida», que
// parece un rechazo sin serlo.
describe('cuando no se sabe si el SII la recibió', () => {
  it('antes de reintentar pregunta, y si ya la tiene no la envía otra vez', async () => {
    sii.enviar.mockRejectedValueOnce(new Error('Se cortó'));
    sii.buscar.mockResolvedValue('recibida');
    await vender();
    await procesar();
    await procesar(enMinutos(2));
    expect(sii.enviar).toHaveBeenCalledTimes(1);
    expect(await boletas()).toMatchObject([{ folio: 1, estado: 'aceptada' }]);
  });

  it('un rechazo no cuenta si el SII tiene la boleta', async () => {
    sii.consultar.mockResolvedValue({ estado: 'rechazada', detalle: 'Envío repetido' });
    sii.buscar.mockResolvedValue('recibida');
    await vender();
    await procesar();
    await procesar(enMinutos(1));
    expect(await boletas()).toMatchObject([{ folio: 1, estado: 'aceptada' }]);
  });

  it('si el SII tiene otra boleta con ese número, queda rechazada', async () => {
    sii.enviar.mockRejectedValueOnce(new Error('Se cortó'));
    sii.buscar.mockResolvedValue('distinta');
    await vender();
    await procesar();
    await procesar(enMinutos(2));
    expect(await rechazadas()).toMatchObject([{ folio: 1, motivo: 'El SII ya tiene otra boleta con este número' }]);
  });
});

describe('emitir de nuevo una rechazada', () => {
  const rechazar = async () => {
    sii.consultar.mockResolvedValueOnce({ estado: 'rechazada', detalle: 'Firma inválida' });
    const venta = await vender();
    await procesar();
    await procesar(enMinutos(1));
    const [{ id }] = await rechazadas();
    return { venta, id };
  };

  it('usa otro número y guarda la anterior', async () => {
    const { venta, id } = await rechazar();
    expect(await emitirDeNuevo(id)).toBe(true);
    expect(await rechazadas()).toEqual([]);
    await procesar(enMinutos(2));
    expect(await base.filas('select venta_id, folio, estado from boletas order by folio')).toEqual([
      { venta_id: venta, folio: 1, estado: 'reemplazada' },
      { venta_id: venta, folio: 2, estado: 'enviada' },
    ]);
    await procesar(enMinutos(5));
    await procesar(enMinutos(9));
    expect(await base.contar('boletas')).toBe(2);
  });

  it('si el SII la aceptó mientras tanto, no emite otra', async () => {
    const { id } = await rechazar();
    await emitirDeNuevo(id);
    sii.buscar.mockResolvedValue('recibida');
    await procesar(enMinutos(2));
    expect(await boletas()).toMatchObject([{ folio: 1, estado: 'aceptada' }]);
  });

  it('sin internet espera: primero hay que saber si la tiene', async () => {
    const { id } = await rechazar();
    await emitirDeNuevo(id);
    sii.buscar.mockRejectedValueOnce(new Error('Sin conexión'));
    await procesar(enMinutos(2));
    expect(await boletas()).toMatchObject([{ folio: 1, estado: 'por_reemplazar' }]);
    await procesar(enMinutos(10));
    expect((await boletas()).map((b) => b.folio)).toEqual([1, 2]);
  });

  it('pedirlo dos veces emite una sola', async () => {
    const { id } = await rechazar();
    expect(await emitirDeNuevo(id)).toBe(true);
    expect(await emitirDeNuevo(id)).toBe(false);
  });

  it('no se puede con una aceptada', async () => {
    await vender();
    await procesar();
    await procesar(enMinutos(1));
    const [{ id }] = await base.filas<{ id: string }>('select id from boletas');
    expect(await emitirDeNuevo(id)).toBe(false);
  });

  it('una rechazada de una venta anulada no pide nada', async () => {
    const { venta } = await rechazar();
    await base.filas("update ventas set estado = 'anulada' where id = $1", [venta]);
    const estado = await avisosBoleta({ carpeta, clave: CLAVE, ahora: AHORA });
    expect(estado).toMatchObject({ rechazadas: [], notas: [] });
  });
});

describe('de punta a punta, con un SII simulado', () => {
  let falso: Awaited<ReturnType<typeof crearSiiFalso>>;
  let conectar: ReturnType<typeof crearConector>;
  const vuelta = (minuto: number) => procesarBoletas({ carpeta, clave: CLAVE, conectar, ahora: enMinutos(minuto) });

  beforeEach(async () => {
    falso = await crearSiiFalso();
    conectar = crearConector();
    carpeta = carpetaPrueba({ config: { sii: falso.direccion } });
  });
  afterEach(() => falso.cerrar());

  it('vende, emite, envía y queda aceptada', async () => {
    await vender();
    await vender('transferencia');
    await vuelta(0);
    await vuelta(1);
    expect((await boletas()).map((b) => [b.folio, b.estado])).toEqual([[1, 'aceptada'], [2, 'aceptada']]);
    expect(falso.tokens()).toBe(1);
  });

  it('si se corta justo al recibirla, no la manda dos veces', async () => {
    falso.fallar('cortar al recibir');
    await vender();
    await vuelta(0);
    expect(await boletas()).toMatchObject([{ estado: 'pendiente' }]);
    falso.fallar(null);
    await vuelta(2);
    expect(await boletas()).toMatchObject([{ folio: 1, estado: 'aceptada' }]);
    expect(falso.recibidos).toHaveLength(1);
  });

  it('una rechazada se emite de nuevo con otro número y la aceptan', async () => {
    falso.fallar('rechazar');
    await vender();
    await vuelta(0);
    await vuelta(1);
    const [{ id, motivo }] = await rechazadas();
    expect(motivo).toBe('Firma del documento inválida');
    falso.fallar(null);
    await emitirDeNuevo(id);
    await vuelta(2);
    await vuelta(3);
    expect((await boletas()).map((b) => [b.folio, b.estado])).toEqual([[1, 'reemplazada'], [2, 'aceptada']]);
    expect([...falso.boletas.keys()]).toEqual(['11111111-1-39-2']);
  });
});

describe('avisos', () => {
  it('recuerda que es un ensayo, y nada más si todo está al día', async () => {
    await vender();
    await procesar();
    expect(await avisos()).toBe('Ensayo de boletas: no son válidas ni se envían al SII.');
  });

  it('una boleta que lleva más de una hora sin enviarse', async () => {
    sii.enviar.mockRejectedValue(new Error('Sin conexión'));
    await vender();
    await procesar();
    expect(await avisos(enMinutos(59))).not.toContain('sin enviar');
    expect(await avisos(enMinutos(61))).toContain('1 boleta lleva más de una hora sin enviarse al SII: Sin conexión.');
  });

  it('una boleta que el SII no contesta en un día', async () => {
    sii.consultar.mockResolvedValue({ estado: 'procesando' });
    await vender();
    await procesar();
    expect(await avisos(enMinutos(25 * 60))).toContain('1 boleta lleva más de un día sin respuesta del SII');
  });

  it('las ventas del día que no se emiten solas', async () => {
    await vender('fiado');
    await vender('mixto');
    expect(await avisos()).toContain('2 ventas fiadas o con pago mixto');
  });

  it('el certificado que está por vencer', async () => {
    carpeta = carpetaPrueba({ vence: enMinutos(10 * 24 * 60) });
    expect(await avisos()).toContain('El certificado digital vence en 10 días');
  });
});

it('pide la nota de crédito de una venta anulada o devuelta después de emitir', async () => {
  const anulada = await vender();
  const devuelta = await vender();
  await vender();
  await procesar();
  await base.filas("update ventas set estado = 'anulada' where id = $1", [anulada]);
  await base.filas('update ventas set devuelto = 300 where id = $1', [devuelta]);
  const { notas } = await avisosBoleta({ carpeta, clave: CLAVE, ahora: AHORA });
  expect(notas).toEqual([
    { id: expect.any(String), folio: 1, monto: 1000 },
    { id: expect.any(String), folio: 2, monto: 300 },
  ]);
});
