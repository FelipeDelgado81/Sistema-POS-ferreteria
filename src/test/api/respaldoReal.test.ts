// @vitest-environment node
// Con pg_dump, pg_restore y un PostgreSQL de verdad. Crea una base propia y la
// borra al final. Solo corre si se indica un PostgreSQL de prueba, por ejemplo:
//   PRUEBA_PG=postgres://postgres:clave@localhost:5432/postgres npm run test:run
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { actualizarEsquema } from '../../../server/lib/esquema';
import { respaldar } from '../../../server/lib/respaldo';
import { restaurar } from '../../../server/lib/restaurar';

const { PRUEBA_PG } = process.env;
const NOMBRE = `prueba_respaldo_${process.pid}`;

describe.skipIf(!PRUEBA_PG)('respaldo y restauración con PostgreSQL real', () => {
  let admin: pg.Client;
  let url: string;
  let carpeta: string;

  const consultar = async (sql: string) => {
    const base = new pg.Client({ connectionString: url });
    await base.connect();
    try {
      return (await base.query(sql)).rows;
    } finally {
      await base.end();
    }
  };
  const proveedores = async () =>
    (await consultar('select razon_social from proveedores order by 1')).map((p) => p.razon_social);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: PRUEBA_PG });
    await admin.connect();
    // Sin privilegios, como la cuenta de la ferretería.
    await admin.query(`create role ${NOMBRE} login password 'prueba'`);
    const direccion = new URL(PRUEBA_PG!);
    direccion.username = NOMBRE;
    direccion.password = 'prueba';
    direccion.pathname = NOMBRE;
    url = direccion.href;
  });
  beforeEach(async () => {
    carpeta = mkdtempSync(path.join(tmpdir(), 'respaldo-real-'));
    await admin.query(`drop database if exists ${NOMBRE}`);
    await admin.query(`create database ${NOMBRE} owner ${NOMBRE}`);
    const base = new pg.Client({ connectionString: url });
    await base.connect();
    await actualizarEsquema(base);
    await base.end();
    await consultar("insert into proveedores (razon_social) values ('Ñandú y Cía.')");
  });
  afterAll(async () => {
    await admin.query(`drop database if exists ${NOMBRE}`);
    await admin.query(`drop role ${NOMBRE}`);
    await admin.end();
  });

  it('vuelve al momento del respaldo y guarda antes lo que había', async () => {
    const { archivo } = await respaldar({ url, carpeta });
    await consultar("update proveedores set razon_social = 'cambiado'; create table nueva (id int)");

    const { previo } = await restaurar({ url, archivo, carpeta });
    expect(await proveedores()).toEqual(['Ñandú y Cía.']);
    expect(await consultar("select to_regclass('nueva') as t")).toEqual([{ t: null }]);

    // El que se guardó antes permite arrepentirse.
    await restaurar({ url, archivo: previo, carpeta });
    expect(await proveedores()).toEqual(['cambiado']);
  });

  it('no revive las sesiones que estaban abiertas ese día', async () => {
    await consultar(`
      insert into usuarios (usuario, nombre, rol, password_hash) values ('ana', 'Ana', 'admin', 'x');
      insert into sesiones (token_hash, usuario_id, expira) select 'x', id, 'infinity' from usuarios;
    `);
    const { archivo } = await respaldar({ url, carpeta });
    await consultar('delete from sesiones');
    await restaurar({ url, archivo, carpeta });
    expect(await consultar('select usuario from usuarios')).toEqual([{ usuario: 'ana' }]);
    expect(await consultar('select 1 from sesiones')).toEqual([]);
  });

  it('sirve en una base recién instalada, y después se puede volver a respaldar', async () => {
    const { archivo } = await respaldar({ url, carpeta });
    await admin.query(`drop database ${NOMBRE}`);
    await admin.query(`create database ${NOMBRE} owner ${NOMBRE}`);
    await restaurar({ url, archivo, carpeta });
    expect(await proveedores()).toEqual(['Ñandú y Cía.']);
    await respaldar({ url, carpeta });
  });

  it('aplica las migraciones que le falten a un respaldo antiguo', async () => {
    const { archivo } = await respaldar({ url, carpeta });
    const migraciones = mkdtempSync(path.join(tmpdir(), 'migraciones-'));
    writeFileSync(path.join(migraciones, '9001_a.sql'), 'create table agregada (id int);');
    expect((await restaurar({ url, archivo, carpeta, migraciones })).migraciones).toEqual(['9001_a.sql']);
  });

  it('con un archivo cortado no cambia nada', async () => {
    const { archivo } = await respaldar({ url, carpeta });
    const cortado = path.join(carpeta, 'cortado.dump');
    const contenido = readFileSync(archivo);
    writeFileSync(cortado, contenido.subarray(0, contenido.length - 2000));
    await expect(restaurar({ url, archivo: cortado, carpeta })).rejects.toThrow('pg_restore');
    expect(await proveedores()).toEqual(['Ñandú y Cía.']);
  });

  it('si la restauración falla a la mitad, los datos quedan como estaban', async () => {
    // Una función que la cuenta de la ferretería no tiene permiso para volver a crear.
    const direccion = new URL(PRUEBA_PG!);
    direccion.pathname = NOMBRE;
    const dueno = new pg.Client({ connectionString: direccion.href });
    await dueno.connect();
    await dueno.query("create function prohibida(int) returns int language internal as 'int4um'");
    await dueno.end();
    const { archivo } = await respaldar({ url, carpeta });
    await expect(restaurar({ url, archivo, carpeta })).rejects.toThrow('psql');
    expect(await proveedores()).toEqual(['Ñandú y Cía.']);
    expect(readdirSync(carpeta).filter((a) => a.endsWith('.sql'))).toEqual([]);
  });
});
