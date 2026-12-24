// PostgreSQL real en memoria (PGlite) para probar las funciones SQL.
// No se conecta a la base de .env.local.
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

export const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n');

// Migraciones posteriores a esquema-0002.sql, en orden.
export const leerMigraciones = () =>
  readdirSync('db/migrations')
    .filter((archivo) => archivo > '0003')
    .sort()
    .map((archivo) => leer(`db/migrations/${archivo}`));

export async function crearBase(esquema = 'db/schema.sql') {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  // Las bases antiguas venían de Supabase, y sus migraciones mencionan estos roles.
  if (esquema !== 'db/schema.sql') {
    await db.exec('create role anon; create role authenticated; create role service_role;');
  }
  await db.exec(leer(esquema));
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
