// Certificado y folios inventados, creados en memoria en cada prueba: ninguno sirve
// ante el SII y ninguna clave queda en el repositorio.
import { createSign, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import forge from 'node-forge';

export const RUT_EMPRESA = '11111111-1';
export const RUT_FIRMANTE = '22222222-2';
export const CLAVE = 'clave-inventada';

const nuevoPar = (bits: number) =>
  generateKeyPairSync('rsa', {
    modulusLength: bits,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });

export function certificadoPrueba(vence = new Date('2040-01-01')): Buffer {
  const par = nuevoPar(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(par.publicKey);
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2020-01-01');
  cert.validity.notAfter = vence;
  const nombre = [
    { name: 'commonName', value: 'Persona Inventada' },
    { type: '2.5.4.5', value: RUT_FIRMANTE },
  ];
  cert.setSubject(nombre);
  cert.setIssuer(nombre);
  const clave = forge.pki.privateKeyFromPem(par.privateKey);
  cert.sign(clave, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(clave, [cert], CLAVE)).getBytes(), 'binary');
}

// `llave` 100 es la del ambiente de pruebas del SII; los folios reales traen otra.
export function foliosPrueba(desde: number, hasta: number, { rut = RUT_EMPRESA, tipo = 39, llave = 100 } = {}): string {
  const par = nuevoPar(1024);
  const clave = forge.pki.publicKeyFromPem(par.publicKey) as forge.pki.rsa.PublicKey;
  const base64 = (numero: forge.jsbn.BigInteger) => {
    const hex = numero.toString(16);
    return Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex').toString('base64');
  };
  const datos =
    `<DA><RE>${rut}</RE><RS>FERRETERIA INVENTADA</RS><TD>${tipo}</TD><RNG><D>${desde}</D><H>${hasta}</H></RNG>` +
    `<FA>2026-12-01</FA><RSAPK><M>${base64(clave.n)}</M><E>${base64(clave.e)}</E></RSAPK><IDK>${llave}</IDK></DA>`;
  const firma = createSign('RSA-SHA1').update(datos).sign(par.privateKey, 'base64');
  return (
    `<?xml version="1.0"?>\n<AUTORIZACION><CAF version="1.0">${datos}<FRMA algoritmo="SHA1withRSA">${firma}</FRMA></CAF>` +
    `<RSASK>${par.privateKey}</RSASK><RSAPUBK>${par.publicKey}</RSAPUBK></AUTORIZACION>`
  );
}

export const configPrueba = {
  desde: '2026-12-01T00:00:00-03:00',
  emisor: {
    rut: RUT_EMPRESA, razonSocial: 'Ferretería Inventada SpA', giro: 'Venta de artículos de ferretería',
    direccion: 'Calle Falsa 123', comuna: 'Santiago',
  },
  resolucion: { fecha: '2026-12-01', numero: 0 },
  valorUf: 40000,
};

// Crear la clave es lento: el certificado normal se reutiliza dentro del mismo archivo de pruebas.
let normal: Buffer | undefined;

// La carpeta con todo lo que se necesita para emitir, como la que tendría la ferretería.
export function carpetaPrueba({ config = {}, folios = [foliosPrueba(1, 1000)], vence }: {
  config?: object; folios?: string[]; vence?: Date;
} = {}): string {
  const carpeta = mkdtempSync(path.join(tmpdir(), 'boletas-'));
  mkdirSync(path.join(carpeta, 'folios'));
  writeFileSync(path.join(carpeta, 'config.json'), JSON.stringify({ ...configPrueba, ...config }));
  writeFileSync(path.join(carpeta, 'firma.pfx'), vence ? certificadoPrueba(vence) : (normal ??= certificadoPrueba()));
  folios.forEach((xml, i) => writeFileSync(path.join(carpeta, 'folios', `${i}.xml`), xml));
  return carpeta;
}
