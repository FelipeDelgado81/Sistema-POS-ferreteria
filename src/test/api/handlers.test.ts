import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/app';

const app = createApp();

describe('api handlers', () => {
  it('GET /api/health responde OK', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      service: 'ferreteria-pos-api',
    });
    expect(res.body.timestamp).toEqual(expect.any(String));
  });

  it.each(['pagina-ajena.cl', 'pagina-ajena.cl:3001'])('no atiende a una página que se hace pasar por el sistema: %s', async (host) => {
    const res = await request(app).get('/api/health').set('Host', host);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Entra desde http://127.0.0.1:3001');
  });

  it.each(['127.0.0.1:3001', 'localhost:5173'])('atiende en %s', async (host) => {
    expect((await request(app).get('/api/health').set('Host', host)).status).toBe(200);
  });

  it('GET /api/health rechaza metodos no permitidos', async () => {
    const res = await request(app).post('/api/health');

    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET');
  });

  it('rutas protegidas sin sesión responden 401', async () => {
    const res = await request(app).get('/api/productos');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Inicia sesión para continuar');
  });

  it('GET /api/caja/actual sin sesión responde 401', async () => {
    const res = await request(app).get('/api/caja/actual');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Inicia sesión para continuar');
  });

  it('GET /api/ventas sin sesión responde 401', async () => {
    const res = await request(app).get('/api/ventas');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Inicia sesión para continuar');
  });

  it('no autoriza a otros sitios a leer la API', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://otro.cl');
    expect(res.headers).not.toHaveProperty('access-control-allow-origin');
  });
});
