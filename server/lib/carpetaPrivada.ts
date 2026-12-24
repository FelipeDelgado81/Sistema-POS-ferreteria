import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync } from 'node:fs';

interface Opciones {
  plataforma?: NodeJS.Platform;
  cuenta?: string;
  ejecutar?: (programa: string, args: string[]) => { status: number | null };
}

// Crea la carpeta, o cierra la que ya existe, para que no la abran las demás cuentas del
// computador. En Windows, una carpeta nueva en C:\ la puede leer cualquiera.
export function crearCarpetaPrivada(
  carpeta: string,
  {
    plataforma = process.platform,
    cuenta = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`,
    ejecutar = (programa, args) => spawnSync(programa, args, { windowsHide: true }),
  }: Opciones = {},
): void {
  mkdirSync(carpeta, { recursive: true });
  if (plataforma !== 'win32') {
    chmodSync(carpeta, 0o700);
    return;
  }
  // Administradores y sistema, por su SID: es igual en cualquier idioma de Windows.
  const permisos = ['*S-1-5-32-544', '*S-1-5-18', cuenta].map((quien) => `${quien}:(OI)(CI)F`);
  if (ejecutar('icacls', [carpeta, '/inheritance:r', '/grant:r', ...permisos]).status !== 0) {
    throw new Error(`No se pudo proteger ${carpeta}. Abre PowerShell como administrador y vuelve a intentarlo.`);
  }
}
