// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../../server/app';

let app: Express;

beforeAll(() => {
  const web = mkdtempSync(path.join(tmpdir(), 'web-'));
  mkdirSync(path.join(web, 'assets'));
  writeFileSync(path.join(web, 'index.html'), '<title>Ferretería</title>');
  writeFileSync(path.join(web, 'assets', 'app-123.js'), 'console.log(1)');
  app = createApp(web);
});

describe('la API también entrega la web', () => {
  it.each(['/', '/ventas', '/login'])('%s abre la aplicación, sin guardarla en caché', async (ruta) => {
    const res = await request(app).get(ruta);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Ferretería');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('entrega los archivos de la aplicación', async () => {
    expect((await request(app).get('/assets/app-123.js')).status).toBe(200);
  });

  it('un archivo que ya no existe da 404, no la página', async () => {
    expect((await request(app).get('/assets/vieja-1.js')).status).toBe(404);
  });

  it('una ruta desconocida de la API responde 404 en JSON', async () => {
    const res = await request(app).get('/api/no-existe');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Ruta no encontrada');
  });
});
