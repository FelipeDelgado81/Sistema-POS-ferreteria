// @vitest-environment node
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { actualizarEsquema } from '../../../server/lib/esquema';

let db: PGlite;
let base: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };

beforeEach(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  // Como `pg`: sin parámetros acepta varias instrucciones juntas.
  base = {
    query: async (sql, params) => (params ? await db.query(sql, params) : (await db.exec(sql)).at(-1)!) as { rows: any[] },
  };
});
afterEach(() => db.close());

function carpetaCon(...migraciones: [string, string][]) {
  const carpeta = mkdtempSync(path.join(tmpdir(), 'migraciones-'));
  for (const [nombre, sql] of migraciones) writeFileSync(path.join(carpeta, nombre), sql);
  return carpeta;
}
const existe = async (tabla: string) =>
  (await db.query<{ t: string | null }>('select to_regclass($1)::text as t', [tabla])).rows[0].t !== null;

it('deja lista una base vacía y no repite nada la segunda vez', async () => {
  expect(await actualizarEsquema(base)).toBe('creada');
  expect(await existe('usuarios')).toBe(true);
  expect(await actualizarEsquema(base)).toEqual([]);
});

it('aplica solo las migraciones nuevas, en orden', async () => {
  await actualizarEsquema(base);
  const carpeta = carpetaCon(
    ['9002_b.sql', 'alter table prueba add column b int;'],
    ['9001_a.sql', 'create table prueba (a int);'],
  );
  expect(await actualizarEsquema(base, carpeta)).toEqual(['9001_a.sql', '9002_b.sql']);
  expect(await actualizarEsquema(base, carpeta)).toEqual([]);
});

it('si una migración falla, no deja nada a medias', async () => {
  await actualizarEsquema(base);
  const carpeta = carpetaCon(['9001_mala.sql', 'create table prueba (a int); select * from no_existe;']);
  await expect(actualizarEsquema(base, carpeta)).rejects.toThrow('9001_mala.sql');
  expect(await existe('prueba')).toBe(false);
  expect(await actualizarEsquema(base, carpetaCon(['9001_mala.sql', 'create table prueba (a int);']))).toEqual(['9001_mala.sql']);
});

it('reconoce una base al día creada a mano, sin tocar sus datos', async () => {
  await actualizarEsquema(base);
  await db.exec("drop table migraciones; insert into proveedores (razon_social) values ('Prueba')");
  // Las bases hechas a mano llegan hasta la 0008; las posteriores se aplican.
  const posteriores = readdirSync('db/migrations').filter((a) => a > '0009').sort();
  expect(await actualizarEsquema(base)).toEqual(posteriores);
  expect((await db.query('select 1 from proveedores')).rows).toHaveLength(1);
});

it('se detiene ante una base antigua que no puede reconocer', async () => {
  await db.exec('create table productos (id int)');
  await expect(actualizarEsquema(base)).rejects.toThrow('versión antigua');
  expect(await existe('migraciones')).toBe(false);
});
