// @vitest-environment node
import { createVerify, createPublicKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadCertificateFromPkcs12, parseCaf, verifyTransmittedEnvelope } from 'dte-sdk';
import { validateAgainstSchema } from 'dte-sdk/schemas';
import { crearBoleta, type VentaBoleta } from '../../../server/lib/boleta/documento';
import { certificadoPrueba, CLAVE, configPrueba, foliosPrueba, RUT_EMPRESA, RUT_FIRMANTE } from './boletaPrueba';

const caf = parseCaf(foliosPrueba(1, 100));
const certificado = loadCertificateFromPkcs12(certificadoPrueba(), CLAVE);
const ahora = new Date('2026-12-24T15:00:00Z');

const venta = (cambios: Partial<VentaBoleta> = {}): VentaBoleta => ({
  fecha: new Date('2026-12-24T14:59:00Z'),
  medioPago: 'efectivo',
  descuento: 0,
  total: 1800,
  items: [{ nombre: 'Martillo', unidad: 'unidad', cantidad: 2, precio: 900 }],
  cliente: null,
  ...cambios,
});
const crear = (cambios: Partial<VentaBoleta> = {}, folio = 7) =>
  crearBoleta({ venta: venta(cambios), folio, caf, certificado, config: configPrueba, ahora });
const dato = (xml: string, etiqueta: string) => new RegExp(`<${etiqueta}>([^<]*)</${etiqueta}>`).exec(xml)?.[1];

describe('crearBoleta', () => {
  it('cumple el esquema oficial del SII', async () => {
    const xml = crear({
      descuento: 115,
      total: 3800,
      items: [
        { nombre: 'Cañería de cobre ½" & codo <T>', unidad: 'metro', cantidad: 2.35, precio: 900 },
        { nombre: 'x'.repeat(120), unidad: 'unidad', cantidad: 2, precio: 900 },
      ],
    });
    expect(await validateAgainstSchema(xml, { schema: 'EnvioBOLETA' })).toEqual([]);
    // Que el revisor de verdad revise.
    expect(await validateAgainstSchema(xml.replace(/<Folio>.*?<\/Folio>/, ''), { schema: 'EnvioBOLETA' })).not.toEqual([]);
  });

  it('la firma y el timbre son válidos', () => {
    const xml = crear();
    expect(verifyTransmittedEnvelope(xml)).toMatchObject({
      valid: true, envelopeSignatureValid: true, documents: [{ folio: 7, signatureValid: true, stampValid: true }],
    });
    expect(verifyTransmittedEnvelope(xml.replace('Martillo', 'Clavo')).valid).toBe(false);
  });

  // Con el verificador de Node, para no confiar solo en la misma librería que firma.
  it('el timbre corresponde a la clave de los folios', () => {
    const ted = /<DD>[\s\S]*?<\/DD>/.exec(crear())![0].replace(/>\s+</g, '><');
    const firma = /<FRMT[^>]*>([^<]+)</.exec(crear())![1];
    const { modulus, exponent } = caf.publicKey;
    const url = (b64: string) => Buffer.from(b64, 'base64').toString('base64url');
    const clave = createPublicKey({ key: { kty: 'RSA', n: url(modulus), e: url(exponent) }, format: 'jwk' });
    expect(createVerify('RSA-SHA1').update(Buffer.from(ted, 'latin1')).verify(clave, firma, 'base64')).toBe(true);
  });

  it('separa el IVA de un precio que ya lo incluye', () => {
    const xml = crear();
    expect([dato(xml, 'MntNeto'), dato(xml, 'IVA'), dato(xml, 'MntTotal')]).toEqual(['1513', '287', '1800']);
    expect([dato(xml, 'PrcItem'), dato(xml, 'QtyItem'), dato(xml, 'UnmdItem')]).toEqual(['900', '2', 'UN']);
  });

  it('identifica la boleta, la ferretería y quién firma', () => {
    const xml = crear();
    expect([dato(xml, 'TipoDTE'), dato(xml, 'Folio'), dato(xml, 'RUTEmisor'), dato(xml, 'RutEnvia'), dato(xml, 'RUTRecep')])
      .toEqual(['39', '7', RUT_EMPRESA, RUT_FIRMANTE, '66666666-6']);
  });

  it('usa el día de la venta en Chile, aunque se emita después', () => {
    // 23:30 del 23 en Chile, ya 24 en hora universal.
    expect(dato(crear({ fecha: new Date('2026-12-24T02:30:00Z') }), 'FchEmis')).toBe('2026-12-23');
  });

  it.each([['efectivo', '1'], ['tarjeta', '2'], ['transferencia', '3']] as const)('informa el pago con %s', (medioPago, codigo) => {
    expect(dato(crear({ medioPago }), 'MedioPago')).toBe(codigo);
  });

  // La firma no admite comillas: sin esto, un clavo de 3" saldría como «Clavo 3».
  it.each([['Clavo 3"', 'Clavo 3 pulg'], ['Codo ½” cobre', 'Codo ½ pulg cobre'], ['Pintura "Mate"', 'Pintura Mate']])(
    'escribe las pulgadas con letras: %s',
    (nombre, esperado) => {
      const xml = crear({ items: [{ nombre, unidad: 'unidad', cantidad: 2, precio: 900 }] });
      expect(dato(xml, 'NmbItem')).toBe(esperado);
    },
  );

  it('descuenta sobre el total de la boleta', () => {
    const xml = crear({ descuento: 300, total: 1500 });
    expect([dato(xml, 'MntTotal'), dato(xml, 'ValorDR')]).toEqual(['1500', '300']);
  });

  it('no emite si el total no es el que se cobró', () => {
    expect(() => crear({ total: 1799 })).toThrow('no coincide con lo cobrado');
  });

  describe('sobre 135 UF', () => {
    const grande = { total: 6000000, items: [{ nombre: 'Cemento', unidad: 'unidad', cantidad: 1000, precio: 6000 }] };

    it('no emite sin nombre y RUT de quien compra', () => {
      expect(() => crear(grande)).toThrow('necesita el nombre y el RUT');
    });

    it('explica que el RUT del cliente está mal escrito', () => {
      expect(() => crear({ ...grande, cliente: { nombre: 'Persona Inventada', rut: '33.333.333-4' } }))
        .toThrow('El RUT de quien compra no es válido');
    });

    it('identifica a quien compra', () => {
      const xml = crear({ ...grande, cliente: { nombre: 'Persona Inventada', rut: '33.333.333-3' } });
      expect([dato(xml, 'RUTRecep'), dato(xml, 'RznSocRecep')]).toEqual(['33333333-3', 'Persona Inventada']);
    });
  });
});
