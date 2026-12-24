// Uso: npm run celular
// Publica en Cloudflare la página con el resumen para el celular y conecta este
// computador con ella. Al repetirlo se cambian las claves.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { direccionPublicada, nuevaClave, ponerVariables } from './lib/celular';

const RAIZ = path.resolve(import.meta.dirname, '..');
const ENV = path.join(RAIZ, '.env.local');
// Se descarga solo al usarlo: el sistema no lo necesita para vender.
const WRANGLER = 'wrangler@4.177.0';

const temporal = mkdtempSync(path.join(tmpdir(), 'ferreteria-'));
const salida = path.join(temporal, 'salida.json');

// `entrada` va por dentro y no como argumento, porque los argumentos quedan a la vista.
function wrangler(args: string[], entrada?: string) {
  const { status } = spawnSync(`npx --yes ${WRANGLER} ${args.join(' ')}`, {
    cwd: path.join(RAIZ, 'celular'),
    env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: salida },
    input: entrada,
    // En Windows npx es un .cmd, y solo se puede abrir así.
    shell: true,
    stdio: [entrada === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
  });
  if (status !== 0) throw new Error('No se pudo completar. Revisa el mensaje de arriba y vuelve a intentarlo.');
}

try {
  const env = readFileSync(ENV, 'utf8');

  console.log('1 de 3. Se abrirá el navegador para entrar a tu cuenta de Cloudflare.');
  wrangler(['login']);

  console.log('\n2 de 3. Publicando la página.');
  wrangler(['deploy']);
  const direccion = direccionPublicada(readFileSync(salida, 'utf8'));

  console.log('\n3 de 3. Guardando las claves.');
  const claveDueno = nuevaClave();
  const claveEnvio = randomBytes(32).toString('hex');
  wrangler(['secret', 'put', 'CLAVE_DUENO'], claveDueno);
  wrangler(['secret', 'put', 'CLAVE_ENVIO'], claveEnvio);
  writeFileSync(ENV, ponerVariables(env, { RESUMEN_URL: direccion, RESUMEN_CLAVE: claveEnvio }));

  console.log(`
Listo. Abre esta página en tu celular:

  ${direccion}

Clave: ${claveDueno}

Anota la clave: no se vuelve a mostrar. Para que empiece a enviar las cifras, reinicia el computador.`);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  rmSync(temporal, { recursive: true, force: true });
}
