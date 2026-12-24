// Deja un usuario con la sesión iniciada en la base en memoria. Express, la
// autenticación y los permisos son los reales.
import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import { base } from './pgFalso';

export const USUARIO_ID = '11111111-1111-1111-1111-111111111111';
export const COOKIE = 'sesion=token-de-prueba';

export async function usarRol(rol: 'admin' | 'seller') {
  await base.filas(
    `insert into usuarios (id, usuario, nombre, rol, password_hash) values ($1, 'ana', 'Ana', $2, 'x')
     on conflict (id) do update set rol = excluded.rol`,
    [USUARIO_ID, rol],
  );
}

export async function reiniciar() {
  vi.stubEnv('DATABASE_URL', 'postgres://prueba');
  await base.db.exec('truncate usuarios cascade');
  await usarRol('admin');
  await base.filas("insert into sesiones (token_hash, usuario_id, expira) values ($1, $2, 'infinity')", [
    createHash('sha256').update('token-de-prueba').digest('hex'),
    USUARIO_ID,
  ]);
}
