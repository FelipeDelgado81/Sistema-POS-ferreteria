import { closeSync, existsSync, fsyncSync, openSync, readdirSync, readFileSync, renameSync, writeSync } from 'node:fs';
import path from 'node:path';
import { loadCertificateFromPkcs12, parseCaf, type Caf, type Certificate } from 'dte-sdk';
import type { ConfigBoleta } from './documento';
import { validarDireccion } from './sii';

// Lo que hace falta para emitir vive en una carpeta aparte y nunca en la base, porque la base
// se copia a un pendrive sin cifrar:
//   config.json         datos de la ferretería (ConfigBoleta)
//   firma.pfx           certificado digital
//   folios/*.xml        rangos de números autorizados por el SII
//   ultimo-folio.json   lo escribe el sistema
export interface Emision {
  config: ConfigBoleta;
  certificado: Certificate;
  folios: Caf[];
}

const FOLIOS_DE_PRUEBA = 100;

// Los datos de la ferretería, que también usa el set de pruebas.
export function exigirEmpresa({ emisor, resolucion }: Pick<ConfigBoleta, 'emisor' | 'resolucion'>, archivo: string): void {
  const falta = (campo: string) => new Error(`Falta «${campo}» en ${archivo}, o no es válido`);
  for (const campo of ['rut', 'razonSocial', 'giro', 'direccion', 'comuna'] as const) {
    if (!emisor?.[campo]) throw falta(`emisor.${campo}`);
  }
  if (!resolucion?.fecha || !Number.isInteger(resolucion.numero)) throw falta('resolucion');
}

function leerConfig(carpeta: string): ConfigBoleta {
  let config: ConfigBoleta;
  try {
    config = JSON.parse(readFileSync(path.join(carpeta, 'config.json'), 'utf8'));
  } catch (err) {
    throw new Error('No se pudo leer config.json de la carpeta de boletas', { cause: err });
  }
  const falta = (campo: string) => new Error(`Falta «${campo}» en config.json, o no es válido`);
  if (Number.isNaN(Date.parse(config.desde))) throw falta('desde');
  if (!(config.valorUf > 0)) throw falta('valorUf');
  exigirEmpresa(config, 'config.json');
  if (config.sii) validarDireccion(config.sii);
  return config;
}

export function leerCertificado(archivo: string, clave: string): Certificate {
  try {
    return loadCertificateFromPkcs12(readFileSync(archivo), clave);
  } catch (err) {
    const motivo: Record<string, string> = {
      CERT_PASSWORD_WRONG: 'La clave del certificado digital no es la correcta',
      CERT_EXPIRED: 'El certificado digital está vencido',
    };
    throw new Error(motivo[(err as { code?: string }).code ?? ''] ?? 'No se pudo leer el certificado digital', { cause: err });
  }
}

export function leerFolios(carpeta: string, rut: string): Caf[] {
  const dir = path.join(carpeta, 'folios');
  const archivos = existsSync(dir) ? readdirSync(dir).filter((a) => a.toLowerCase().endsWith('.xml')) : [];
  const simple = (valor: string) => valor.replace(/\./g, '').toUpperCase();
  return archivos
    .map((archivo) => {
      let caf: Caf;
      try {
        caf = parseCaf(readFileSync(path.join(dir, archivo), 'latin1'));
      } catch (err) {
        throw new Error(`No se pudo leer el archivo de folios ${archivo}`, { cause: err });
      }
      if (caf.documentType !== 39) throw new Error(`Los folios de ${archivo} no son de boleta`);
      if (simple(caf.issuerRut) !== simple(rut)) throw new Error(`Los folios de ${archivo} son de otra empresa`);
      // Todavía no se envía nada al SII: gastar aquí un número real dejaría una venta sin boleta.
      if (caf.keyId !== FOLIOS_DE_PRUEBA) throw new Error(`${archivo} trae folios reales, y esto todavía es un ensayo`);
      return caf;
    })
    .sort((a, b) => a.range.from - b.range.from);
}

export function leerCarpeta(carpeta: string, clave: string): Emision {
  const config = leerConfig(carpeta);
  return { config, certificado: leerCertificado(path.join(carpeta, 'firma.pfx'), clave), folios: leerFolios(carpeta, config.emisor.rut) };
}

export function siguienteFolio(folios: Caf[], ultimo: number): { folio: number; caf: Caf } | null {
  const caf = folios.find(({ range }) => range.to > ultimo);
  return caf ? { caf, folio: Math.max(caf.range.from, ultimo + 1) } : null;
}

export const foliosRestantes = (folios: Caf[], ultimo: number): number =>
  folios.reduce((suma, { range }) => suma + Math.max(0, range.to - Math.max(range.from - 1, ultimo)), 0);

// El último número usado se anota también fuera de la base: si se vuelve a un respaldo
// antiguo, la base ya no sabe de los números que se usaron después.
export interface UltimoFolio {
  folio: number;
  fecha: string;
  // Se volvió a un respaldo que solo llegaba hasta el folio `base`. Las ventas anteriores a
  // `corte` pudieron tener boleta: no se emiten de nuevo.
  restaurado?: { base: number; folio: number; corte: string; visto: string };
}

const ULTIMO = 'ultimo-folio.json';

export function anotarUltimoFolio(carpeta: string, ultimo: UltimoFolio): void {
  const destino = path.join(carpeta, ULTIMO);
  const archivo = openSync(`${destino}.tmp`, 'w');
  try {
    writeSync(archivo, JSON.stringify(ultimo));
    fsyncSync(archivo);
  } finally {
    closeSync(archivo);
  }
  renameSync(`${destino}.tmp`, destino);
}

// `enBase` es el folio más alto que conoce la base, o 0 si no hay boletas.
export function leerUltimoFolio(carpeta: string, enBase: number): UltimoFolio {
  const archivo = path.join(carpeta, ULTIMO);
  if (!existsSync(archivo)) {
    if (enBase > 0) throw new Error(`Falta ${ULTIMO} en la carpeta de boletas: sin él se podrían repetir números`);
    return { folio: 0, fecha: new Date(0).toISOString() };
  }
  try {
    const ultimo = JSON.parse(readFileSync(archivo, 'utf8'));
    if (Number.isInteger(ultimo.folio) && !Number.isNaN(Date.parse(ultimo.fecha))) return ultimo;
  } catch {
    // Cortado o editado a mano: cae en el mismo error.
  }
  throw new Error(`No se entiende ${ULTIMO} de la carpeta de boletas: sin él se podrían repetir números`);
}
