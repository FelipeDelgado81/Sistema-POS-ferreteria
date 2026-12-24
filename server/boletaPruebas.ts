// Uso: npm run boleta-pruebas
// Crea los archivos que pide el SII para aprobar el sistema de boletas. No envía nada: se suben
// a mano en su sitio de pruebas. La carpeta queda fuera del repositorio y de los respaldos.
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { crearCarpetaPrivada } from './lib/carpetaPrivada';
import { generarArchivos, guardarDatos, leerSet, resumirSet } from './lib/boleta/setPruebas';
import { abrirTerminal } from './lib/terminal';

const CARPETA = path.resolve(import.meta.dirname, '../../ferreteria-boletas-prueba');

try {
  const terminal = abrirTerminal();
  // Tendrá el certificado digital, que firma a nombre de la empresa.
  crearCarpetaPrivada(CARPETA);
  mkdirSync(path.join(CARPETA, 'folios'), { recursive: true });

  if (!existsSync(path.join(CARPETA, 'datos.json'))) {
    console.log('Escribe los datos de la ferretería tal como aparecen en el SII. Se preguntan una sola vez.');
    guardarDatos(CARPETA, {
      rut: await terminal.preguntar('RUT de la empresa: '),
      razonSocial: await terminal.preguntar('Razón social: '),
      giro: await terminal.preguntar('Giro: '),
      direccion: await terminal.preguntar('Dirección: '),
      comuna: await terminal.preguntar('Comuna: '),
      resolucion: await terminal.preguntar('Fecha de resolución que muestra el sitio de pruebas (como 2026-12-31): '),
    });
    console.log(`
Datos guardados. Ahora copia estos tres archivos y vuelve a ejecutar este comando:

  ${CARPETA}
    - el certificado digital (.pfx o .p12)
    - el set de pruebas que entrega el SII (.txt)
  ${path.join(CARPETA, 'folios')}
    - los folios de prueba (.xml)`);
    process.exit(0);
  }

  console.log(`Esto es lo que se entendió del set de pruebas:\n\n${resumirSet(leerSet(CARPETA))}\n`);
  if (!/^s[ií]?$/i.test((await terminal.preguntar('¿Es igual al del SII? (s/n): ')).trim())) {
    throw new Error('No se creó nada.');
  }
  const clave = await terminal.preguntarClave('Clave del certificado (no se verá al escribir, y no se guarda): ');
  const { boletas, folios } = await generarArchivos({ carpeta: CARPETA, clave, ahora: new Date() });
  console.log(`
Listo. No se ha enviado nada. Sube estos dos archivos al sitio de pruebas del SII, en este orden:

  1. ${boletas}
  2. ${folios}

Anota el número de envío del primero: es el que se informa al pedir la revisión.`);
  process.exit(0);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
