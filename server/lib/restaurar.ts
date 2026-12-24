import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { actualizarEsquema } from './esquema';
import { CARPETA, ejecutarPrograma, entornoPg, volcar } from './respaldo';

interface Opciones {
  url: string;
  archivo: string;
  carpeta?: string;
  migraciones?: string;
}

// Reemplaza todos los datos por los del respaldo. Antes guarda los actuales, y
// si algo falla la base queda como estaba.
export async function restaurar({ url, archivo, carpeta = CARPETA, migraciones }: Opciones) {
  mkdirSync(carpeta, { recursive: true });
  const marca = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
  const previo = path.join(carpeta, `antes-de-restaurar-${marca}.dump`);
  const sql = path.join(carpeta, 'restaurar.sql');

  try {
    // Pasa por un archivo, y no directo a psql, para saber que se leyó completo
    // antes de cambiar nada.
    await ejecutarPrograma('pg_restore', ['--no-owner', '--no-privileges', '--file', sql, archivo], {});
    await volcar(url, previo);
    await ejecutarPrograma(
      'psql',
      [
        '--no-psqlrc', '--no-password', '--quiet', '--single-transaction', '--set', 'ON_ERROR_STOP=1',
        '--command', 'drop schema public cascade; create schema public;',
        '--file', sql,
      ],
      entornoPg(url),
    );
  } finally {
    // Tiene los datos de los clientes a la vista.
    rmSync(sql, { force: true });
  }

  const base = new pg.Client({ connectionString: url });
  await base.connect();
  try {
    const aplicadas = await actualizarEsquema(base, migraciones);
    // Las que estaban abiertas el día del respaldo no deben volver a servir.
    await base.query('delete from sesiones');
    return { previo, migraciones: aplicadas };
  } finally {
    await base.end();
  }
}
