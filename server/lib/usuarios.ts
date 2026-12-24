import { hashearClave, LARGO_MAXIMO, LARGO_MINIMO } from './claves';
import { consultar } from './db';
import { createHttpError } from './http';
import { leerTexto } from './limites';

export const ROLES = ['admin', 'seller'];

export const USUARIO_MAXIMO = 100;

export const normalizarUsuario = (valor: unknown) => String(valor ?? '').trim().toLowerCase();

export function validarUsuario(usuario: string): void {
  if (!usuario || /\s/.test(usuario)) {
    throw createHttpError(400, 'El usuario no puede estar vacío ni tener espacios');
  }
  if (usuario.length > USUARIO_MAXIMO) {
    throw createHttpError(400, `El usuario puede tener hasta ${USUARIO_MAXIMO} letras`);
  }
}

export function validarNombre(nombre: unknown): string {
  const limpio = leerTexto(nombre, 200);
  if (!limpio) throw createHttpError(400, 'El nombre es obligatorio');
  return limpio;
}

export async function validarYHashear(clave: unknown): Promise<string> {
  if (typeof clave !== 'string' || clave.length < LARGO_MINIMO) {
    throw createHttpError(400, `La contraseña debe tener al menos ${LARGO_MINIMO} caracteres`);
  }
  if (clave.length > LARGO_MAXIMO) {
    throw createHttpError(400, `La contraseña puede tener hasta ${LARGO_MAXIMO} caracteres`);
  }
  return hashearClave(clave);
}

// Para el comando `crear-admin`: crea el primer administrador o le devuelve el
// acceso a uno que olvidó su contraseña.
export async function guardarAdmin(usuario: string, nombre: string, clave: string): Promise<'creado' | 'actualizado'> {
  const normalizado = normalizarUsuario(usuario);
  validarUsuario(normalizado);

  const [{ id, creado }] = await consultar(
    `insert into usuarios (usuario, nombre, rol, password_hash) values ($1, $2, 'admin', $3)
     on conflict (usuario) do update
     set nombre = excluded.nombre, rol = 'admin', password_hash = excluded.password_hash, activo = true
     returning id, created_at = now() as creado`,
    [normalizado, validarNombre(nombre), await validarYHashear(clave)],
  );
  await consultar('delete from sesiones where usuario_id = $1', [id]);
  return creado ? 'creado' : 'actualizado';
}
