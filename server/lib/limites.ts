import { createHttpError } from './http';

// Ninguna ferretería mueve esto de una vez: es un cero de más. Sin un tope, un error al
// escribir puede dejar la caja sin poder cuadrarse.
const MONTO_MAXIMO = 99_999_999;

export function exigirMontoRazonable(monto: number): void {
  if (monto > MONTO_MAXIMO) {
    throw createHttpError(400, 'El monto no puede pasar de $99.999.999. Revisa si sobra un cero');
  }
}

// Texto opcional, sin espacios a los lados. Vacío es null.
export function leerTexto(valor: unknown, maximo = 500): string | null {
  const texto = String(valor || '').trim();
  if (texto.length > maximo) throw createHttpError(400, `El texto es muy largo: el máximo es de ${maximo} letras`);
  return texto || null;
}
