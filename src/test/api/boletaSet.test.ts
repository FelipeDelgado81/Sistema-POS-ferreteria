// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyFolioConsumptionSignature, verifyTransmittedEnvelope } from 'dte-sdk';
import { validateAgainstSchema } from 'dte-sdk/schemas';
import { certificadoPrueba, CLAVE, configPrueba, foliosPrueba, RUT_EMPRESA, RUT_FIRMANTE } from './boletaPrueba';
import { generarArchivos, guardarDatos, leerSet, resumirSet } from '../../../server/lib/boleta/setPruebas';

// Imita la forma del set que entrega el SII, con productos inventados.
const SET = `SET BASICO - NUMERO DE ATENCION: 1

CASO-1
==============
Item\tCantidad\tPrecio Unitario
Martillo\t1\t19.900
Cinta aisladora\t2\t990

CASO-2
==============
Item\tCantidad\tPrecio Unitario
Tuerca afecta\t8\t1590
Folleto exento\t2\t1000

CASO-3
==============
Item\tCantidad\tPrecio Unitario
Clavos\t5\t700
OBSERVACIONES: "Se debe informar en el XML Unidad de medida en Kg."
`;

const { emisor, resolucion } = configPrueba;
// 22:30 del 23 en Chile, ya 24 en hora universal.
const AHORA = new Date('2026-12-24T01:30:00Z');
const certificado = certificadoPrueba();
let carpeta: string;

beforeEach(() => {
  carpeta = mkdtempSync(path.join(tmpdir(), 'set-'));
  mkdirSync(path.join(carpeta, 'folios'));
  writeFileSync(path.join(carpeta, 'certificado del dueño.pfx'), certificado);
  writeFileSync(path.join(carpeta, 'folios', 'a.xml'), foliosPrueba(1, 5));
  writeFileSync(path.join(carpeta, 'set.txt'), SET);
  writeFileSync(path.join(carpeta, 'datos.json'), JSON.stringify({ emisor, resolucion }));
});

const generar = (ahora = AHORA) => generarArchivos({ carpeta, clave: CLAVE, ahora });
const leer = (archivo: string) => readFileSync(archivo, 'latin1');
const todos = (xml: string, etiqueta: string) => [...xml.matchAll(new RegExp(`<${etiqueta}>([^<]*)<`, 'g'))].map((m) => m[1]);

describe('leer el set', () => {
  it('entiende casos, cantidades, precios, exentos y unidad de medida', () => {
    const casos = leerSet(carpeta);
    expect(casos.map((c) => c.items.length)).toEqual([2, 2, 1]);
    expect(resumirSet(casos)).toBe(
      'CASO-1\n  Martillo · 1 × $19.900\n  Cinta aisladora · 2 × $990\n' +
        'CASO-2\n  Tuerca afecta · 8 × $1.590\n  Folleto exento · 2 × $1.000 · exento\n' +
        'CASO-3\n  Clavos · 5 Kg × $700',
    );
  });

  it.each([
    ['sin archivo', null, 'set de pruebas (.txt)'],
    ['sin casos', 'cualquier cosa', 'No se encontró ningún caso'],
    ['un caso sin productos', `${SET}\nCASO-4\n====\n`, 'CASO-4 quedó sin productos'],
    ['un producto que no se entiende', SET.replace('Clavos\t5\t700', 'Clavos\t5\t700\nTornillos cinco $100'), 'Tornillos cinco $100'],
  ])('se detiene: %s', (_caso, texto, mensaje) => {
    if (texto === null) carpeta = mkdtempSync(path.join(tmpdir(), 'vacia-'));
    else writeFileSync(path.join(carpeta, 'set.txt'), texto);
    expect(() => leerSet(carpeta)).toThrow(mensaje);
  });

  it('acepta el archivo con el nombre que traiga', () => {
    renameSync(path.join(carpeta, 'set.txt'), path.join(carpeta, 'SET 123.txt.TXT'));
    expect(leerSet(carpeta)).toHaveLength(3);
  });

  it('muestra las observaciones que no sabe cumplir', () => {
    writeFileSync(path.join(carpeta, 'set.txt'), SET.replace('Se debe informar en el XML Unidad de medida en Kg.', 'Usar otra cosa'));
    expect(resumirSet(leerSet(carpeta))).toContain('Clavos · 5 × $700\n  OJO, el sistema no cumple esto solo: Usar otra cosa');
  });

  it('lee también un archivo guardado con otra codificación', () => {
    writeFileSync(path.join(carpeta, 'set.txt'), Buffer.from(SET.replace('Martillo', 'Cañería'), 'latin1'));
    expect(leerSet(carpeta)[0].items[0].name).toBe('Cañería');
  });
});

describe('los dos archivos para subir', () => {
  it('cumplen los esquemas oficiales y sus firmas son válidas', async () => {
    const { boletas, folios } = await generar();
    const [sobre, reporte] = [leer(boletas), leer(folios)];
    expect(await validateAgainstSchema(sobre, { schema: 'EnvioBOLETA' })).toEqual([]);
    expect(await validateAgainstSchema(reporte, { schema: 'ConsumoFolio' })).toEqual([]);
    expect(verifyTransmittedEnvelope(sobre).valid).toBe(true);
    expect(verifyFolioConsumptionSignature(reporte).valid).toBe(true);
  });

  it('hay una boleta por caso, con su referencia al set y la fecha de Chile', async () => {
    const xml = leer((await generar()).boletas);
    expect(todos(xml, 'Folio')).toEqual(['1', '2', '3']);
    expect(todos(xml, 'CodRef')).toEqual(['SET', 'SET', 'SET']);
    expect(todos(xml, 'RazonRef')).toEqual(['CASO-1', 'CASO-2', 'CASO-3']);
    expect(new Set(todos(xml, 'FchEmis'))).toEqual(new Set(['2026-12-23']));
    expect(todos(xml, 'UnmdItem')).toEqual(['Kg']);
    expect([todos(xml, 'MntExe'), todos(xml, 'MntTotal')]).toEqual([['2000'], ['21880', '14720', '3500']]);
    expect([todos(xml, 'RutEmisor')[0], todos(xml, 'RutEnvia')[0]]).toEqual([RUT_EMPRESA, RUT_FIRMANTE]);
  });

  it('el reporte suma las mismas boletas', async () => {
    const xml = leer((await generar()).folios);
    expect([todos(xml, 'MntTotal'), todos(xml, 'FoliosUtilizados'), todos(xml, 'Inicial'), todos(xml, 'Final')])
      .toEqual([['40100'], ['3'], ['1'], ['3']]);
    expect(todos(xml, 'FchInicio')).toEqual(['2026-12-23']);
  });

  it('al repetirlo sube el número de envío del reporte', async () => {
    expect(todos(leer((await generar()).folios), 'SecEnvio')).toEqual(['1']);
    expect(todos(leer((await generar()).folios), 'SecEnvio')).toEqual(['2']);
  });

  it('usa los folios más nuevos si se piden otros', async () => {
    writeFileSync(path.join(carpeta, 'folios', 'b.xml'), foliosPrueba(6, 10));
    expect(todos(leer((await generar()).boletas), 'Folio')).toEqual(['6', '7', '8']);
  });

  it('no sale nada a internet', async () => {
    const red = vi.fn();
    vi.stubGlobal('fetch', red);
    await generar();
    vi.unstubAllGlobals();
    expect(red).not.toHaveBeenCalled();
  });

  it('avisa si faltan folios', async () => {
    writeFileSync(path.join(carpeta, 'folios', 'a.xml'), foliosPrueba(1, 2));
    await expect(generar()).rejects.toThrow('El set pide 3 boletas y solo hay 2 folios');
  });

  it('no acepta folios reales', async () => {
    writeFileSync(path.join(carpeta, 'folios', 'a.xml'), foliosPrueba(1, 5, { llave: 300 }));
    await expect(generar()).rejects.toThrow('folios reales');
  });

  it('pide un solo certificado', async () => {
    writeFileSync(path.join(carpeta, 'otro.p12'), certificado);
    await expect(generar()).rejects.toThrow('un solo archivo con el certificado digital');
  });
});

describe('los datos de la ferretería', () => {
  const respuestas = { ...emisor, resolucion: '2026-12-01' };

  it('quedan guardados para la próxima vez', async () => {
    guardarDatos(carpeta, { ...respuestas, rut: '11.111.111-1', comuna: ' Ñuñoa ' });
    const xml = leer((await generar()).boletas);
    expect([todos(xml, 'RutEmisor')[0], todos(xml, 'CmnaOrigen')[0], todos(xml, 'FchResol')[0], todos(xml, 'NroResol')[0]])
      .toEqual([RUT_EMPRESA, 'Ñuñoa', '2026-12-01', '0']);
  });

  it.each([
    ['un RUT mal escrito', { rut: '11111111-2' }, 'El RUT no es válido'],
    ['un dato vacío', { giro: ' ' }, 'Falta «emisor.giro»'],
    ['una fecha al revés', { resolucion: '01-12-2026' }, 'La fecha no es válida'],
  ])('no se guardan con %s', (_caso, cambio, mensaje) => {
    expect(() => guardarDatos(carpeta, { ...respuestas, ...cambio })).toThrow(mensaje);
  });
});
