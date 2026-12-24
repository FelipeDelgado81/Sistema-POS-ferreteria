import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

interface Conexion {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

const DB = path.resolve(import.meta.dirname, '../../db');
const MIGRACIONES = path.join(DB, 'migrations');
// La tabla `migraciones` se agregó después de esta: una base que ya la tiene
// aplicada, pero no lleva el registro, se creó a mano.
const ULTIMA_A_MANO = '0008_usuarios.sql';

const leer = (archivo: string) => readFileSync(archivo, 'utf8').replace(/\r\n/g, '\n');

async function enTransaccion(base: Conexion, tarea: () => Promise<void>) {
  await base.query('begin');
  try {
    await tarea();
    await base.query('commit');
  } catch (err) {
    await base.query('rollback');
    throw err;
  }
}

// Crea las tablas en una base vacía o aplica las migraciones que falten.
export async function actualizarEsquema(base: Conexion, carpeta = MIGRACIONES): Promise<'creada' | string[]> {
  const archivos = readdirSync(carpeta).filter((a) => a.endsWith('.sql')).sort();
  const [hay] = (await base.query(
    `select to_regclass('public.migraciones') is not null as registro,
            to_regclass('public.productos') is not null as productos,
            to_regclass('public.usuarios') is not null as usuarios`,
  )).rows;

  const registrar = async (lista: string[]) => {
    await base.query('insert into migraciones (archivo) select unnest($1::text[])', [lista]);
  };
  const crearRegistro = async (lista: string[]) => {
    await base.query('create table migraciones (archivo text primary key, aplicada timestamptz not null default now())');
    await registrar(lista);
  };

  if (!hay.registro && !hay.productos) {
    // schema.sql ya incluye todas las migraciones.
    await enTransaccion(base, async () => {
      await base.query(leer(path.join(DB, 'schema.sql')));
      await crearRegistro(archivos);
    });
    return 'creada';
  }
  if (!hay.registro) {
    if (!hay.usuarios) {
      throw new Error('La base es de una versión antigua: aplica a mano las migraciones que falten, hasta la 0008.');
    }
    await enTransaccion(base, () => crearRegistro(archivos.filter((a) => a <= ULTIMA_A_MANO)));
  }

  const aplicadas = new Set((await base.query('select archivo from migraciones')).rows.map((f) => f.archivo));
  const pendientes = archivos.filter((a) => !aplicadas.has(a));
  for (const archivo of pendientes) {
    try {
      await enTransaccion(base, async () => {
        await base.query(leer(path.join(carpeta, archivo)));
        await registrar([archivo]);
      });
    } catch (err) {
      throw new Error(`No se pudo aplicar ${archivo}: ${(err as Error).message}`, { cause: err });
    }
  }
  return pendientes;
}
