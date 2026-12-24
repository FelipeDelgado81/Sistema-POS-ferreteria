import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

// scrypt es lento a propósito: si alguien copia la base, probar contraseñas le
// cuesta tiempo y memoria. Los parámetros van en el hash para poder subirlos.
const N = 2 ** 15;
const R = 8;
const P = 3;

export const LARGO_MINIMO = 8;
export const LARGO_MAXIMO = 200;

function derivar(clave: string, sal: Buffer, largo: number, { N, r, p }: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(clave.normalize('NFKC'), sal, largo, { N, r, p, maxmem: 256 * N! * r! }, (err, hash) =>
      err ? reject(err) : resolve(hash),
    );
  });
}

export async function hashearClave(clave: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await derivar(clave, sal, 32, { N, r: R, p: P });
  return ['scrypt', N, R, P, sal.toString('base64'), hash.toString('base64')].join('$');
}

export async function verificarClave(clave: string, guardado: string): Promise<boolean> {
  const [tipo, n, r, p, sal, hash] = guardado.split('$');
  if (tipo !== 'scrypt' || !hash) return false;
  const esperado = Buffer.from(hash, 'base64');
  const obtenido = await derivar(clave, Buffer.from(sal, 'base64'), esperado.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(obtenido, esperado);
}
