import { procesarBoletas } from './cola';
import { siiDeEnsayo } from './ensayo';

const CADA_MS = 30_000;

// null si no se activó, que es como viene de fábrica.
export function opcionesBoleta(): { carpeta: string; clave: string } | null {
  const { BOLETA_CARPETA: carpeta, BOLETA_CLAVE: clave = '' } = process.env;
  return carpeta ? { carpeta, clave } : null;
}

// Corre aparte de la venta: si algo falla aquí, se sigue vendiendo igual.
export function programarBoletas(): boolean {
  const opciones = opcionesBoleta();
  if (!opciones) return false;

  const sii = siiDeEnsayo();
  let ocupado = false;
  let error: string | null = null;
  const vuelta = async () => {
    // De a una: dos vueltas a la vez podrían tomar el mismo folio.
    if (ocupado) return;
    ocupado = true;
    try {
      await procesarBoletas({ ...opciones, conectar: () => sii });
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
