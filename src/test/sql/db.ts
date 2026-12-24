// PostgreSQL real en memoria (PGlite) para probar las funciones SQL.
// No se conecta a Supabase.
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

export const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n');

export const leerMigraciones = () =>
  readdirSync('supabase/migrations')
    .sort()
    .map((archivo) => leer(`supabase/migrations/${archivo}`));

export async function crearBase() {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(leer('supabase/schema.sql'));
  await db.exec("set timezone = 'UTC'");

  const filas = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await db.query<T>(sql, params)).rows;

  return {
    db,
    filas,
    insertar: async (sql: string, params: unknown[] = []) =>
      (await filas<{ id: string }>(sql, params))[0].id,
    contar: async (tabla: string) =>
      (await filas<{ n: number }>(`select count(*)::int as n from ${tabla}`))[0].n,
  };
}

export type Base = Awaited<ReturnType<typeof crearBase>>;
