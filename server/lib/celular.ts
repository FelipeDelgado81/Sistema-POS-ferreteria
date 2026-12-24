import { randomBytes, randomInt } from 'node:crypto';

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

// `wrangler` ejecuta el programa de Cloudflare, y `leerSalida` entrega el archivo que escribe.
export function publicarPagina(wrangler: (args: string[], entrada?: string) => void, leerSalida: () => string) {
  try {
    console.log('1 de 3. Se abrirá el navegador para entrar a tu cuenta de Cloudflare.');
    wrangler(['login']);

    console.log('\n2 de 3. Publicando la página.');
    wrangler(['deploy']);
    const direccion = direccionPublicada(leerSalida());

    console.log('\n3 de 3. Guardando las claves.');
    const claveDueno = nuevaClave();
    const claveEnvio = randomBytes(32).toString('hex');
    wrangler(['secret', 'put', 'CLAVE_DUENO'], claveDueno);
    wrangler(['secret', 'put', 'CLAVE_ENVIO'], claveEnvio);
    return { direccion, claveDueno, claveEnvio };
  } finally {
    // Que la cuenta de Cloudflare no quede abierta en este Windows.
    try {
      wrangler(['logout']);
    } catch {
      console.error('No se pudo cerrar la cuenta de Cloudflare en este computador. Vuelve a ejecutar este comando.');
    }
  }
}
