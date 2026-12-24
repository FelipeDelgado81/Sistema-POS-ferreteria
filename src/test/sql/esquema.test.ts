// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearBase, leerMigraciones, type Base } from './db';

let base: Base;

beforeAll(async () => {
  base = await crearBase();
}, 30000);

afterAll(async () => {
  await base?.db.close();
});

const FUNCIONES = `
  select p.oid::regprocedure::text as firma,
         pg_get_functiondef(p.oid) as definicion,
         has_function_privilege('public', p.oid, 'execute') as publica
  from pg_proc p
  join pg_language l on l.oid = p.prolang
  where p.pronamespace = 'public'::regnamespace and l.lanname = 'plpgsql'
  order by 1`;

const COLUMNAS = `
  select table_name, column_name, data_type, column_default, is_nullable
  from information_schema.columns
  where table_schema = 'public'
  order by 1, 2`;

describe('schema.sql', () => {
  it('solo el dueño de la base puede ejecutar las funciones de negocio', async () => {
    const funciones = await base.filas<Record<string, unknown>>(FUNCIONES);
    const negocio = funciones.filter((f) => f.firma !== 'set_updated_at()');
    expect(negocio.length).toBeGreaterThanOrEqual(4);
    expect(negocio.filter((f) => f.publica)).toEqual([]);
  });

  it('es igual a migrar una base existente', async () => {
    const migrada = await crearBase('src/test/sql/esquema-0002.sql');
    for (const migracion of leerMigraciones()) await migrada.db.exec(migracion);

    expect(await migrada.filas(FUNCIONES)).toEqual(await base.filas(FUNCIONES));
    expect(await migrada.filas(COLUMNAS)).toEqual(await base.filas(COLUMNAS));
    await migrada.db.close();
  }, 30000);
});
