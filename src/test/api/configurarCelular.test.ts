// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { direccionPublicada, nuevaClave, ponerVariables, publicarPagina } from '../../../server/lib/celular';

it('agrega las variables sin tocar las demás, y al repetir las reemplaza', () => {
  const original = 'DATABASE_URL=postgres://a:b=c@localhost/x\r\nRESPALDO_COPIA=E:\\copias';
  const una = ponerVariables(original, { RESUMEN_URL: 'https://x', RESUMEN_CLAVE: '1' });
  expect(una).toBe(`${original}\nRESUMEN_URL=https://x\nRESUMEN_CLAVE=1\n`);
  expect(ponerVariables(una, { RESUMEN_CLAVE: '2$&' })).toBe(`${original}\nRESUMEN_URL=https://x\nRESUMEN_CLAVE=2$&\n`);
});

it('la clave es larga, distinta cada vez y sin letras que se confundan', () => {
  const clave = nuevaClave();
  expect(clave).toMatch(/^([a-hjkmnp-z2-9]{4}-){3}[a-hjkmnp-z2-9]{4}$/);
  expect(nuevaClave()).not.toBe(clave);
});

it('lee la dirección que informa Cloudflare', () => {
  const salida = '{"type":"wrangler-session"}\n{"type":"deploy","targets":["https://ferreteria-resumen.ana.workers.dev"]}\n';
  expect(direccionPublicada(salida)).toBe('https://ferreteria-resumen.ana.workers.dev');
  expect(() => direccionPublicada('{"type":"wrangler-session"}')).toThrow('dirección');
});

const salida = () => '{"type":"deploy","targets":["https://x.workers.dev"]}';

it('publica, guarda las dos claves y sale de la cuenta de Cloudflare', () => {
  const wrangler = vi.fn();
  const { direccion, claveDueno, claveEnvio } = publicarPagina(wrangler, salida);
  expect(direccion).toBe('https://x.workers.dev');
  expect(wrangler.mock.calls).toEqual([
    [['login']],
    [['deploy']],
    [['secret', 'put', 'CLAVE_DUENO'], claveDueno],
    [['secret', 'put', 'CLAVE_ENVIO'], claveEnvio],
    [['logout']],
  ]);
});

it('si algo falla, igual sale de la cuenta y dice qué falló', () => {
  const wrangler = vi.fn(([orden]: string[]) => {
    if (orden === 'deploy' || orden === 'logout') throw new Error(`falló ${orden}`);
  });
  expect(() => publicarPagina(wrangler, salida)).toThrow('falló deploy');
  expect(wrangler).toHaveBeenLastCalledWith(['logout']);
});
