import { createMemoryTokenCache } from 'dte-sdk';
import type { Emision } from './carpeta';
import { procesarBoletas, type Sii } from './cola';
import { siiDeEnsayo } from './ensayo';
import { siiDirecto } from './sii';

const CADA_MS = 30_000;

// null si no se activó, que es como viene de fábrica.
export function opcionesBoleta(): { carpeta: string; clave: string } | null {
  const { BOLETA_CARPETA: carpeta, BOLETA_CLAVE: clave = '' } = process.env;
  return carpeta ? { carpeta, clave } : null;
}

export function crearConector(): (emision: Emision) => Sii {
  const ensayo = siiDeEnsayo();
  const sesiones = createMemoryTokenCache();
  return ({ config, certificado }) =>
    config.sii ? siiDirecto({ direccion: config.sii, certificado, rutEmpresa: config.emisor.rut, sesiones }) : ensayo;
}

// Corre aparte de la venta: si algo falla aquí, se sigue vendiendo igual.
export function programarBoletas(): boolean {
  const opciones = opcionesBoleta();
  if (!opciones) return false;

  const conectar = crearConector();
  let ocupado = false;
  let error: string | null = null;
  const vuelta = async () => {
    // De a una: dos vueltas a la vez podrían tomar el mismo folio.
    if (ocupado) return;
    ocupado = true;
    try {
      await procesarBoletas({ ...opciones, conectar });
      if (error) console.log(`${new Date().toISOString()} Las boletas se volvieron a emitir`);
      error = null;
    } catch (err) {
      const { message } = err as Error;
      if (message !== error) console.error(`${new Date().toISOString()} No se emiten boletas: ${message}`);
      error = message;
    } finally {
      ocupado = false;
    }
  };
  void vuelta();
  setInterval(vuelta, CADA_MS);
  return true;
}
