import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { fechaChile } from './fechas';

// Junto a la carpeta del sistema y no dentro: así no se pierden si se borra o
// se vuelve a descargar. En la ferretería es C:\ferreteria-respaldos.
export const CARPETA = process.env.RESPALDOS || path.resolve(import.meta.dirname, '../../../ferreteria-respaldos');
export const CONSERVAR = 30;

const DIARIO = /^ferreteria-\d{4}-\d{2}-\d{2}\.dump$/;
const ESTADO = 'estado.json';

export type Ejecutar = (programa: string, args: string[], env: NodeJS.ProcessEnv) => Promise<void>;

export interface Estado {
  ultimo: string;
  // null si no se configuró una segunda copia.
  copia: { ultima: string | null; error: string | null } | null;
}

interface Opciones {
  url: string;
  carpeta?: string;
  copia?: string;
  ahora?: Date;
  ejecutar?: Ejecutar;
}

// En Windows, PostgreSQL no agrega sus programas al PATH.
export function buscarPrograma(nombre: string, programas = process.env.ProgramFiles): string {
  const raiz = programas && path.join(programas, 'PostgreSQL');
  if (!raiz || !existsSync(raiz)) return nombre;
  const [encontrado] = readdirSync(raiz)
    .sort((a, b) => Number(b) - Number(a))
    .map((version) => path.join(raiz, version, 'bin', `${nombre}.exe`))
    .filter((archivo) => existsSync(archivo));
  return encontrado ?? nombre;
}

export const ejecutarPrograma: Ejecutar = (nombre, args, env) =>
  new Promise((resolve, reject) => {
    const proceso = spawn(buscarPrograma(nombre), args, {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let errores = '';
    proceso.stderr.on('data', (texto) => (errores += texto));
    proceso.on('error', (err) =>
      reject(new Error(`No se pudo abrir ${nombre}. ¿Está instalado PostgreSQL?`, { cause: err })),
    );
    proceso.on('close', (codigo) =>
      codigo === 0 ? resolve() : reject(new Error(`${nombre} falló: ${errores.trim() || `código ${codigo}`}`)),
    );
  });

// Por variables de entorno: los argumentos de un programa los puede ver
// cualquier cuenta del computador.
export function entornoPg(url: string): NodeJS.ProcessEnv {
  const { hostname, port, username, password, pathname } = new URL(url);
  return {
    PGHOST: hostname,
    PGPORT: port || '5432',
    PGUSER: decodeURIComponent(username),
    PGPASSWORD: decodeURIComponent(password),
    PGDATABASE: decodeURIComponent(pathname.slice(1)),
  };
}

export function leerEstado(carpeta = CARPETA): Estado | null {
  try {
    return JSON.parse(readFileSync(path.join(carpeta, ESTADO), 'utf8'));
  } catch {
    return null;
  }
}

// Lee el archivo completo, sin tocar ninguna base: falla si está cortado o dañado.
export const verificar = (archivo: string, ejecutar = ejecutarPrograma) =>
  ejecutar('pg_restore', ['--file=-', archivo], {});

// Escribe primero con otro nombre: si algo falla a medias, el respaldo anterior queda intacto.
async function guardar(destino: string, ejecutar: Ejecutar, escribir: (archivo: string) => Promise<void> | void) {
  const temporal = path.join(path.dirname(destino), 'en-curso.tmp');
  try {
    await escribir(temporal);
    await verificar(temporal, ejecutar);
    // Que quede en el disco, y no solo en memoria, antes de reemplazar al anterior.
    const archivo = await open(temporal, 'r+');
    try {
      await archivo.sync();
    } finally {
      await archivo.close();
    }
    renameSync(temporal, destino);
  } finally {
    rmSync(temporal, { force: true });
  }
}

// Cuenta archivos y no días: si los respaldos dejaran de hacerse, no se borra ninguno.
function borrarAntiguos(carpeta: string, reciente: string) {
  const anteriores = readdirSync(carpeta).filter((a) => DIARIO.test(a) && a !== reciente).sort().reverse();
  for (const archivo of anteriores.slice(CONSERVAR - 1)) rmSync(path.join(carpeta, archivo));
}

export async function volcar(url: string, destino: string, ejecutar = ejecutarPrograma) {
  await guardar(destino, ejecutar, (archivo) =>
    ejecutar('pg_dump', ['--format=custom', '--no-password', '--file', archivo], entornoPg(url)),
  );
}

// Un archivo por día, que se renueva cada vez que se ejecuta en el mismo día.
export async function respaldar({ url, carpeta = CARPETA, copia, ahora = new Date(), ejecutar = ejecutarPrograma }: Opciones) {
  mkdirSync(carpeta, { recursive: true });
  const nombre = `ferreteria-${fechaChile(ahora)}.dump`;
  const archivo = path.join(carpeta, nombre);
  await volcar(url, archivo, ejecutar);
  borrarAntiguos(carpeta, nombre);

  const estado: Estado = { ultimo: ahora.toISOString(), copia: null };
  if (copia) {
    try {
      // Sin crear las carpetas de más arriba: si falta el pendrive, tiene que fallar.
      if (!existsSync(copia)) mkdirSync(copia);
      await guardar(path.join(copia, nombre), ejecutar, (temporal) => copyFileSync(archivo, temporal));
      borrarAntiguos(copia, nombre);
      estado.copia = { ultima: ahora.toISOString(), error: null };
    } catch (err) {
      estado.copia = { ultima: leerEstado(carpeta)?.copia?.ultima ?? null, error: (err as Error).message };
    }
  }
  writeFileSync(path.join(carpeta, ESTADO), JSON.stringify(estado));

  if (estado.copia?.error) {
    throw new Error(`El respaldo se hizo, pero no la segunda copia en ${copia}: ${estado.copia.error}`);
  }
  return archivo;
}

// Dos días: un domingo cerrado no debe dar una falsa alarma el lunes.
const ATRASO_MS = 48 * 60 * 60 * 1000;

const formatoDia = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long' });

// Lo que debe saber el administrador, o null si está todo al día.
export function avisoRespaldo(estado: Estado | null, ahora = new Date()): string | null {
  const atrasado = (fecha: string) => ahora.getTime() - new Date(fecha).getTime() > ATRASO_MS;
  const dia = (fecha: string) => formatoDia.format(new Date(fecha));

  if (!estado) return 'Todavía no hay ningún respaldo de los datos.';
  if (atrasado(estado.ultimo)) return `Los datos no se respaldan desde el ${dia(estado.ultimo)}.`;
  if (estado.copia && (!estado.copia.ultima || atrasado(estado.copia.ultima))) {
    const desde = estado.copia.ultima ? ` desde el ${dia(estado.copia.ultima)}` : '';
    return `La segunda copia del respaldo no se hace${desde}. Revisa que el pendrive esté conectado.`;
  }
  return null;
}
