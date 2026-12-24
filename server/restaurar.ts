// Uso: instalacion\restaurar.ps1, que además apaga el sistema mientras tanto.
// Sin un archivo, muestra los respaldos para elegir. Con --si no pide confirmar.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { getRequiredEnv } from './lib/env';
import { CARPETA } from './lib/respaldo';
import { restaurar } from './lib/restaurar';
import { abrirTerminal } from './lib/terminal';

const args = process.argv.slice(2);
const sinConfirmar = args.includes('--si');
let archivo = args.find((a) => a !== '--si');

try {
  const url = getRequiredEnv('DATABASE_URL');
  const terminal = archivo && sinConfirmar ? null : abrirTerminal();

  if (!archivo) {
    const respaldos = existsSync(CARPETA)
      ? readdirSync(CARPETA).filter((a) => a.endsWith('.dump')).sort().reverse()
      : [];
    if (!respaldos.length) throw new Error(`No hay respaldos en ${CARPETA}`);
    respaldos.forEach((nombre, i) => console.log(`${String(i + 1).padStart(3)}. ${nombre}`));
    const elegido = respaldos[Number(await terminal!.preguntar('Número del respaldo: ')) - 1];
    if (!elegido) throw new Error('Ese número no está en la lista. No se cambió nada.');
    archivo = path.join(CARPETA, elegido);
  }
  if (!existsSync(archivo)) throw new Error(`No existe ${archivo}. No se cambió nada.`);

  if (!sinConfirmar) {
    console.log(`Se reemplazarán todos los datos actuales por los de ${archivo}`);
    const respuesta = await terminal!.preguntar('Escribe RESTAURAR para continuar: ');
    if (respuesta.trim() !== 'RESTAURAR') throw new Error('No se cambió nada.');
  }
  terminal?.cerrar();

  const { previo } = await restaurar({ url, archivo });
  console.log(`Datos restaurados. Los que había antes quedaron en ${previo}`);
  console.log('También volvieron los usuarios y contraseñas de ese día: revísalos en la pantalla Usuarios.');
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
