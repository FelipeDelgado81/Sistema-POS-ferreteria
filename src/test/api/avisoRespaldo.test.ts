// @vitest-environment node
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar } from './sesionPrueba';

vi.mock('pg', () => import('./pgFalso'));

const carpeta = mkdtempSync(path.join(tmpdir(), 'aviso-'));
vi.stubEnv('RESPALDOS', carpeta);
const { createApp } = await import('../../../server/app');
const app = createApp();

const hace = (horas: number) => new Date(Date.now() - horas * 60 * 60 * 1000).toISOString();
const avisoCon = async (estado: unknown) => {
  writeFileSync(path.join(carpeta, 'estado.json'), JSON.stringify(estado));
  const res = await request(app).get('/api/respaldo').set('Cookie', COOKIE);
  expect(res.status).toBe(200);
  return res.body.aviso;
};

beforeEach(reiniciar);
afterAll(() => base.db.close());

it('no avisa si el respaldo y su copia están al día', async () => {
  expect(await avisoCon({ ultimo: hace(20), copia: null })).toBeNull();
  expect(await avisoCon({ ultimo: hace(1), copia: { ultima: hace(1), error: null } })).toBeNull();
});

it('avisa si nunca se ha respaldado', async () => {
  expect(await avisoCon(null)).toMatch('Todavía no hay ningún respaldo');
});

it('avisa si el respaldo dejó de hacerse', async () => {
  expect(await avisoCon({ ultimo: hace(72), copia: null })).toMatch('no se respaldan desde el');
});

it('avisa si la segunda copia dejó de hacerse, pero no por una falla de un rato', async () => {
  expect(await avisoCon({ ultimo: hace(1), copia: { ultima: hace(72), error: 'x' } })).toMatch('pendrive');
  expect(await avisoCon({ ultimo: hace(1), copia: { ultima: null, error: 'x' } })).toMatch('pendrive');
  expect(await avisoCon({ ultimo: hace(1), copia: { ultima: hace(3), error: 'x' } })).toBeNull();
});
