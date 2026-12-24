// @vitest-environment node
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { crearCarpetaPrivada } from '../../../server/lib/carpetaPrivada';

const nueva = () => path.join(mkdtempSync(path.join(tmpdir(), 'privada-')), 'boletas');

it('en Windows deja entrar solo a los administradores, al sistema y a quien la crea', () => {
  const carpeta = nueva();
  const ejecutar = vi.fn(() => ({ status: 0 }));
  crearCarpetaPrivada(carpeta, { plataforma: 'win32', cuenta: 'PC\\Ana María', ejecutar });
  expect(statSync(carpeta).isDirectory()).toBe(true);
  expect(ejecutar).toHaveBeenCalledWith('icacls', [
    carpeta, '/inheritance:r', '/grant:r', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-18:(OI)(CI)F', 'PC\\Ana María:(OI)(CI)F',
  ]);
});

it('si no se pudo proteger, se detiene antes de guardar nada ahí', () => {
  const ejecutar = () => ({ status: 5 });
  expect(() => crearCarpetaPrivada(nueva(), { plataforma: 'win32', cuenta: 'PC\\Ana', ejecutar })).toThrow('No se pudo proteger');
});

it.skipIf(process.platform === 'win32')('en otros sistemas solo entra quien la crea', () => {
  const carpeta = nueva();
  crearCarpetaPrivada(carpeta);
  expect(statSync(carpeta).mode & 0o777).toBe(0o700);
});
