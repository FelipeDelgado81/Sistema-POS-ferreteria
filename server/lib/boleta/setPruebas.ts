import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createEnvelope, createFolioConsumption, issueDocument, signEnvelope, signFolioConsumption, toSiiRut } from 'dte-sdk';
import { parseReceiptsTestSet, type ReceiptsTestCase } from 'dte-sdk/portal';
import { esFechaValida, fechaChile } from '../fechas';
import { exigirEmpresa, leerCertificado, leerFolios } from './carpeta';
import type { ConfigBoleta } from './documento';

// Para aprobar un sistema propio, el SII entrega un «set de pruebas»: una lista de ventas
// inventadas que hay que convertir en boletas. Aquí se crean los archivos que pide, que se
// suben a mano en su sitio de pruebas. No usa la base ni la red. La carpeta lleva:
//   datos.json       datos de la ferretería
//   *.pfx o *.p12    certificado digital
//   folios/*.xml     números de prueba
//   *.txt            el set, tal como lo entrega el SII
//   para-subir/N/    lo escribe el sistema
type Datos = Pick<ConfigBoleta, 'emisor' | 'resolucion'>;

const DATOS = 'datos.json';
// En el ambiente de pruebas la resolución siempre es la 0.
const RESOLUCION_DE_PRUEBA = 0;

export function guardarDatos(carpeta: string, respuestas: Datos['emisor'] & { resolucion: string }): void {
  const { resolucion: fecha, ...emisor } = Object.fromEntries(
    Object.entries(respuestas).map(([campo, valor]) => [campo, valor.trim()]),
  ) as typeof respuestas;
  const datos: Datos = { emisor, resolucion: { fecha, numero: RESOLUCION_DE_PRUEBA } };
  exigirEmpresa(datos, 'los datos');
  if (!esFechaValida(fecha)) throw new Error('La fecha no es válida: escríbela como 2026-12-31');
  try {
    emisor.rut = toSiiRut(emisor.rut);
  } catch (err) {
    throw new Error('El RUT no es válido', { cause: err });
  }
  writeFileSync(path.join(carpeta, DATOS), JSON.stringify(datos, null, 2));
}

function leerDatos(carpeta: string): Datos {
  let datos: Datos;
  try {
    datos = JSON.parse(readFileSync(path.join(carpeta, DATOS), 'utf8'));
  } catch (err) {
    throw new Error(`No se pudo leer ${DATOS}`, { cause: err });
  }
  exigirEmpresa(datos, DATOS);
  return datos;
}

// Se busca por la extensión, porque Windows la esconde y es fácil equivocarse al cambiar el nombre.
function unicoArchivo(carpeta: string, extension: RegExp, nombre: string): string {
  const archivos = readdirSync(carpeta).filter((a) => extension.test(a));
  if (archivos.length !== 1) throw new Error(`Debe haber un solo archivo con ${nombre} en ${carpeta}, y hay ${archivos.length}`);
  return path.join(carpeta, archivos[0]);
}

function leerTexto(archivo: string): string {
  const contenido = readFileSync(archivo);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(contenido);
  } catch {
    return new TextDecoder('windows-1252').decode(contenido);
  }
}

const contarProductos = (casos: readonly ReceiptsTestCase[]) => casos.reduce((suma, { items }) => suma + items.length, 0);

export function leerSet(carpeta: string): readonly ReceiptsTestCase[] {
  const texto = leerTexto(unicoArchivo(carpeta, /\.txt$/i, 'el set de pruebas (.txt)'));
  const casos = parseReceiptsTestSet(texto);
  if (casos.length === 0) throw new Error('No se encontró ningún caso en el set de pruebas');
  const vacio = casos.find(({ items }) => items.length === 0);
  if (vacio) throw new Error(`CASO-${vacio.number} quedó sin productos en el set de pruebas`);

  // dte-sdk se salta en silencio las líneas que no entiende, y el SII rechazaría el set incompleto.
  let productos = 0;
  let enProductos = false;
  for (const linea of texto.split('\n').map((l) => l.trim())) {
    if (/^CASO-?\d/i.test(linea)) enProductos = false;
    else if (/Item.*Cantidad.*Precio/.test(linea)) enProductos = true;
    else if (enProductos && linea && !/^(=|OBSERVACION)/.test(linea)) {
      productos += 1;
      const hastaAqui = parseReceiptsTestSet(`CASO-1\nItem Cantidad Precio\n${linea}`);
      if (contarProductos(hastaAqui) === 0) {
        throw new Error(`No se entiende esta línea del set de pruebas: «${linea}». Entre columnas va un tabulador o dos espacios.`);
      }
    }
  }
  if (productos !== contarProductos(casos)) throw new Error('No se entienden todos los productos del set de pruebas');
  return casos;
}

// «Se debe informar en el XML Unidad de medida en Kg.»
const unidadPedida = (observacion: string) => /unidad de medida en\s+(\w+)/i.exec(observacion)?.[1];
const unidadDe = (caso: ReceiptsTestCase) => caso.observations.map(unidadPedida).find(Boolean);

// Para compararlo a simple vista con el del SII antes de firmar.
export function resumirSet(casos: readonly ReceiptsTestCase[]): string {
  return casos
    .flatMap((caso) => {
      const unidad = unidadDe(caso);
      return [
        `CASO-${caso.number}`,
        ...caso.items.map(({ name, quantity, unitPrice, exempt }) =>
          `  ${name} · ${quantity.toLocaleString('es-CL')}${unidad ? ` ${unidad}` : ''} × $${unitPrice.toLocaleString('es-CL')}` +
          (exempt ? ' · exento' : '')),
        ...caso.observations.filter((o) => !unidadPedida(o)).map((o) => `  OJO, el sistema no cumple esto solo: ${o}`),
      ];
    })
    .join('\n');
}

// Cada intento queda en su carpeta. Su número es también el del envío del reporte, que el SII
// exige mayor que el anterior.
function nuevoIntento(carpeta: string): { numero: number; destino: string } {
  const base = path.join(carpeta, 'para-subir');
  mkdirSync(base, { recursive: true });
  const numero = Math.max(0, ...readdirSync(base).map(Number).filter(Number.isInteger)) + 1;
  return { numero, destino: path.join(base, String(numero)) };
}

export interface ArchivosSet {
  boletas: string;
  folios: string;
}

export async function generarArchivos({ carpeta, clave, ahora }: {
  carpeta: string; clave: string; ahora: Date;
}): Promise<ArchivosSet> {
  const { emisor, resolucion } = leerDatos(carpeta);
  const casos = leerSet(carpeta);
  const certificado = leerCertificado(unicoArchivo(carpeta, /\.(pfx|p12)$/i, 'el certificado digital (.pfx o .p12)'), clave);
  if (!certificado.rut) throw new Error('El certificado digital no trae el RUT de su dueño');

  const caf = leerFolios(carpeta, emisor.rut).at(-1);
  if (!caf) throw new Error('Falta el archivo de folios de prueba en la carpeta «folios»');
  const disponibles = caf.range.to - caf.range.from + 1;
  if (disponibles < casos.length) throw new Error(`El set pide ${casos.length} boletas y solo hay ${disponibles} folios`);

  const fecha = fechaChile(ahora);
  const documentos = casos.map((caso, i) =>
    issueDocument({
      document: {
        type: 39,
        folio: caf.range.from + i,
        issueDate: fecha,
        issuer: {
          rut: emisor.rut,
          businessName: emisor.razonSocial,
          businessActivity: emisor.giro,
          address: emisor.direccion,
          commune: emisor.comuna,
        },
        items: caso.items.map(({ name, quantity, unitPrice, exempt }) => ({
          name, quantity, unitPrice, unit: unidadDe(caso), exempt: exempt || undefined,
        })),
        pricesIncludeVat: true,
        receiptReferences: [{ code: 'SET', reason: `CASO-${caso.number}` }],
      },
      caf,
      certificate: certificado,
      now: ahora,
      verify: true,
    }));

  const { numero, destino } = nuevoIntento(carpeta);
  const caratula = {
    issuerRut: emisor.rut,
    senderRut: certificado.rut,
    resolutionDate: resolucion.fecha,
    resolutionNumber: resolucion.numero,
  };
  const sobre = signEnvelope(createEnvelope({ kind: 'receipt', documents: documentos, cover: caratula, now: ahora }), certificado);
  const reporte = signFolioConsumption(
    createFolioConsumption({
      cover: { ...caratula, sequence: numero },
      entries: documentos.map(({ header: { totals } }, i) => ({
        type: 39,
        folio: caf.range.from + i,
        issueDate: fecha,
        netAmount: totals.netAmount,
        vatAmount: totals.vatAmount,
        exemptAmount: totals.exemptAmount,
        totalAmount: totals.totalAmount,
      })),
      now: ahora,
    }),
    certificado,
  );

  mkdirSync(destino);
  const archivos = { boletas: path.join(destino, '1-boletas.xml'), folios: path.join(destino, '2-reporte-de-folios.xml') };
  // El SII los pide en ISO-8859-1.
  writeFileSync(archivos.boletas, sobre.xml, 'latin1');
  writeFileSync(archivos.folios, reporte.xml, 'latin1');
  return archivos;
}
