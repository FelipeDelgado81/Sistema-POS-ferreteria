import { randomInt } from 'node:crypto';

// Sin 0, o, 1, l ni i, que se confunden al copiarla en el teléfono.
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789';

export const nuevaClave = () =>
  Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETRAS[randomInt(LETRAS.length)]).join('')).join('-');

// Cambia o agrega variables en el texto de .env.local y deja lo demás igual.
export function ponerVariables(texto: string, variables: Record<string, string>): string {
  const nuevas = Object.entries(variables);
  const lineas = texto.split('\n').filter((linea) => !nuevas.some(([nombre]) => linea.startsWith(`${nombre}=`)));
  while (lineas.at(-1)?.trim() === '') lineas.pop();
  return [...lineas, ...nuevas.map(([nombre, valor]) => `${nombre}=${valor}`), ''].join('\n');
}

// `salida` es el archivo que escribe Wrangler: un JSON por línea.
export function direccionPublicada(salida: string): string {
  for (const linea of salida.split('\n').filter(Boolean)) {
    const { type, targets } = JSON.parse(linea);
    const direccion = type === 'deploy' && targets?.find((t: string) => t.startsWith('https://'));
    if (direccion) return direccion;
  }
  throw new Error('Cloudflare no informó la dirección de la página.');
}
