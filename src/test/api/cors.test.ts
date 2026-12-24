import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/app';

const pedir = (origen: string) => request(createApp()).get('/api/health').set('Origin', origen);
const cabecera = 'access-control-allow-origin';

afterEach(() => vi.unstubAllEnvs());

describe('CORS', () => {
  it('por defecto no autoriza a otros sitios', async () => {
    vi.stubEnv('CORS_ORIGINS', '');
    expect((await pedir('https://otro.cl')).headers).not.toHaveProperty(cabecera);
  });

  it('autoriza solo los orígenes configurados', async () => {
    vi.stubEnv('CORS_ORIGINS', 'http://localhost:5173, https://pos.cl');
    expect((await pedir('https://pos.cl')).headers[cabecera]).toBe('https://pos.cl');
    expect((await pedir('https://otro.cl')).headers).not.toHaveProperty(cabecera);
  });
});
