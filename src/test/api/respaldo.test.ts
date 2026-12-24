// @vitest-environment node
// pg_dump y pg_restore se reemplazan aquí por archivos de texto. Con los
// programas reales se prueba en respaldoReal.test.ts.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { buscarPrograma, leerEstado, respaldar, type Ejecutar } from '../../../server/lib/respaldo';

const url = 'postgres://ferreteria:secreta@localhost:5432/ferreteria';
const ahora = new Date('2026-12-24T15:00:00Z');
let raiz: string;
let carpeta: string;
let datos: string;

const ejecutar: Ejecutar = async (programa, args) => {
  const archivo = args.at(-1)!;
  if (programa === 'pg_dump') writeFileSync(archivo, datos);
  else if (readFileSync(archivo, 'utf8').includes('dañado')) throw new Error('archivo dañado');
};
const correr = (opciones = {}) => respaldar({ url, carpeta, ahora, ejecutar, ...opciones });

beforeEach(() => {
  raiz = mkdtempSync(path.join(tmpdir(), 'respaldo-'));
  carpeta = path.join(raiz, 'respaldos');
  datos = 'ventas de hoy';
});

it('guarda un archivo por día y lo renueva durante el día', async () => {
  await correr();
  datos = 'más ventas';
  await correr({ ahora: new Date('2026-12-24T20:00:00Z') });
  expect(readdirSync(carpeta).sort()).toEqual(['estado.json', 'ferreteria-2026-12-24.dump']);
  expect(readFileSync(path.join(carpeta, 'ferreteria-2026-12-24.dump'), 'utf8')).toBe('más ventas');
  expect(leerEstado(carpeta)?.ultimo).toBe('2026-12-24T20:00:00.000Z');
});

it('usa el día de Chile aunque en UTC ya sea mañana', async () => {
  await correr({ ahora: new Date('2026-12-25T01:00:00Z') });
  expect(existsSync(path.join(carpeta, 'ferreteria-2026-12-24.dump'))).toBe(true);
});

it('si el respaldo nuevo sale dañado, conserva el anterior', async () => {
  await correr();
  datos = 'dañado';
  await expect(correr({ ahora: new Date('2026-12-24T20:00:00Z') })).rejects.toThrow('archivo dañado');
  expect(readdirSync(carpeta).sort()).toEqual(['estado.json', 'ferreteria-2026-12-24.dump']);
  expect(readFileSync(path.join(carpeta, 'ferreteria-2026-12-24.dump'), 'utf8')).toBe('ventas de hoy');
  expect(leerEstado(carpeta)?.ultimo).toBe(ahora.toISOString());
});

it('conserva los 30 últimos y no toca otros archivos', async () => {
  mkdirSync(carpeta);
  for (let dia = 1; dia <= 30; dia++) {
    writeFileSync(path.join(carpeta, `ferreteria-2026-11-${String(dia).padStart(2, '0')}.dump`), 'x');
  }
  writeFileSync(path.join(carpeta, 'antes-de-restaurar-2026-01-01.dump'), 'x');
  await correr();
  const quedan = readdirSync(carpeta);
  expect(quedan.filter((a) => a.startsWith('ferreteria-'))).toHaveLength(30);
  expect(quedan).not.toContain('ferreteria-2026-11-01.dump');
  expect(quedan).toContain('ferreteria-2026-11-02.dump');
  expect(quedan).toContain('antes-de-restaurar-2026-01-01.dump');
});

it('no borra el recién hecho aunque el reloj del computador esté atrasado', async () => {
  mkdirSync(carpeta);
  for (let dia = 1; dia <= 30; dia++) {
    writeFileSync(path.join(carpeta, `ferreteria-2026-11-${String(dia).padStart(2, '0')}.dump`), 'x');
  }
  await correr({ ahora: new Date('2009-01-01T15:00:00Z') });
  expect(readdirSync(carpeta)).toContain('ferreteria-2009-01-01.dump');
});

it('deja una segunda copia en otra carpeta', async () => {
  const copia = path.join(raiz, 'pendrive');
  await correr({ copia });
  expect(readdirSync(copia)).toEqual(['ferreteria-2026-12-24.dump']);
  expect(leerEstado(carpeta)?.copia).toEqual({ ultima: ahora.toISOString(), error: null });
});

it('sin el pendrive igual respalda, y anota que falta la copia', async () => {
  const copia = path.join(raiz, 'pendrive');
  await correr({ copia });
  const despues = new Date('2026-12-25T15:00:00Z');
  const sinPendrive = path.join(raiz, 'no-conectado', 'respaldos');
  await expect(correr({ copia: sinPendrive, ahora: despues })).rejects.toThrow('segunda copia');
  const estado = leerEstado(carpeta)!;
  expect(estado.ultimo).toBe(despues.toISOString());
  expect(estado.copia?.ultima).toBe(ahora.toISOString());
  expect(estado.copia?.error).toBeTruthy();
});

it('no deja la contraseña a la vista en los argumentos', async () => {
  const vistos: { args: string[]; clave?: string }[] = [];
  await correr({
    ejecutar: (async (programa, args, env) => {
      vistos.push({ args, clave: env.PGPASSWORD });
      await ejecutar(programa, args, env);
    }) satisfies Ejecutar,
  });
  expect(vistos[0].clave).toBe('secreta');
  expect(JSON.stringify(vistos.map((v) => v.args))).not.toContain('secreta');
});

it('en Windows usa los programas de la versión más nueva de PostgreSQL', () => {
  for (const version of ['9.6', '16', '17']) {
    mkdirSync(path.join(raiz, 'PostgreSQL', version, 'bin'), { recursive: true });
    writeFileSync(path.join(raiz, 'PostgreSQL', version, 'bin', 'pg_dump.exe'), '');
  }
  expect(buscarPrograma('pg_dump', raiz)).toBe(path.join(raiz, 'PostgreSQL', '17', 'bin', 'pg_dump.exe'));
  expect(buscarPrograma('pg_dump', undefined)).toBe('pg_dump');
});
