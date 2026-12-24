// Uso: npm run preparar-base
// La primera vez crea la base y guarda su clave en .env.local. Después, solo
// aplica las migraciones que falten. Nunca borra datos.
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { actualizarEsquema } from './lib/esquema';
import { abrirTerminal } from './lib/terminal';

const ENV = '.env.local';
const NOMBRE = 'ferreteria';

async function pedirClavePostgres() {
  const terminal = abrirTerminal();
  const clave = await terminal.preguntarClave('Contraseña de PostgreSQL, la que elegiste al instalarlo (no se verá): ');
  terminal.cerrar();
  return clave;
}

async function crearBase(): Promise<string> {
  const admin = new pg.Client({
    host: 'localhost',
    user: process.env.PGUSER ?? 'postgres',
    password: process.env.PGPASSWORD ?? (await pedirClavePostgres()),
    database: 'postgres',
  });
  await admin.connect();
  try {
    // Solo letras y números: se puede poner tal cual en el SQL y en la dirección.
    const clave = randomBytes(24).toString('hex');
    const { rows: roles } = await admin.query('select 1 from pg_roles where rolname = $1', [NOMBRE]);
    await admin.query(`${roles.length ? 'alter' : 'create'} role ${NOMBRE} login password '${clave}'`);

    const { rows: bases } = await admin.query('select 1 from pg_database where datname = $1', [NOMBRE]);
    if (!bases.length) {
      await admin.query(
        `create database ${NOMBRE} owner ${NOMBRE} template template0 encoding 'UTF8' locale_provider icu icu_locale 'es-CL'`,
      );
    }
    return `postgres://${NOMBRE}:${clave}@localhost:${admin.port}/${NOMBRE}`;
  } finally {
    await admin.end();
  }
}

function guardarEnv(url: string) {
  const previo = existsSync(ENV) ? readFileSync(ENV, 'utf8') : '';
  const salto = previo && !previo.endsWith('\n') ? '\n' : '';
  appendFileSync(ENV, `${salto}DATABASE_URL=${url}\n`, { mode: 0o600 });
}

try {
  if (existsSync(ENV)) process.loadEnvFile(ENV);
  let url = process.env.DATABASE_URL;
  if (!url) {
    url = await crearBase();
    guardarEnv(url);
  }

  const base = new pg.Client({ connectionString: url });
  await base.connect();
  const resultado = await actualizarEsquema(base);
  await base.end();

  if (resultado === 'creada') console.log('Base creada.');
  else if (resultado.length) console.log(`Base actualizada: ${resultado.join(', ')}`);
  else console.log('La base ya estaba al día.');
} catch (err) {
  const { code, message } = err as { code?: string; message: string };
  if (code === '28P01') console.error('La contraseña de PostgreSQL no es correcta. Vuelve a intentarlo.');
  else if (code === 'ECONNREFUSED') console.error('PostgreSQL no responde. Revisa que esté instalado y encendido.');
  else console.error(message);
  process.exit(1);
}
