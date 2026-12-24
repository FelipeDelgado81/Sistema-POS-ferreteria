import { execFile } from 'node:child_process';
import path from 'node:path';
import { createHttpError } from '../http';

const SCRIPT = path.join(import.meta.dirname, 'windows.ps1');
const ESPERA_MS = 20_000;

const MOTIVO: Record<string, string> = {
  NO_EXISTE: 'Windows no encuentra la impresora elegida. Revisa cuál está elegida en la pantalla Impresora',
  APAGADA: 'La impresora está apagada, desconectada o con un error',
  SIN_PAPEL: 'La impresora no tiene papel',
  TAPA_ABIERTA: 'La impresora tiene la tapa abierta',
  EN_PAUSA: 'La impresora está en pausa en Windows',
};

function ejecutar(accion: 'listar' | 'enviar', entrada = '', impresora = ''): Promise<string> {
  if (process.platform !== 'win32') {
    return Promise.reject(createHttpError(503, 'La impresora de tickets solo funciona en Windows'));
  }
  return new Promise((resolve, reject) => {
    const proceso = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, accion],
      { timeout: ESPERA_MS, windowsHide: true, env: { ...process.env, IMPRESORA: impresora } },
      (err, salida, detalle) => {
        if (!err) return resolve(salida.trim());
        console.error(`${new Date().toISOString()} La impresora falló: ${detalle || err.message}`);
        reject(createHttpError(503, 'Windows no pudo usar la impresora'));
      },
    );
    // Si PowerShell no alcanza a partir, el error ya llega por la función de arriba.
    proceso.stdin?.on('error', () => {});
    proceso.stdin?.end(entrada);
  });
}

export const listarImpresoras = async (): Promise<string[]> =>
  (await ejecutar('listar')).split(/\r?\n/).filter(Boolean);

// Manda los datos tal cual, sin que el controlador de Windows los convierta en una página.
export async function enviar(impresora: string, datos: Buffer): Promise<void> {
  const resultado = await ejecutar('enviar', datos.toString('base64'), impresora);
  if (resultado !== 'OK') throw createHttpError(503, MOTIVO[resultado] ?? 'Windows no pudo usar la impresora');
}
