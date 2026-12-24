// Uso: npm run crear-admin
// Crea un administrador, o le cambia la contraseña si ya existe.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { guardarAdmin } from './lib/usuarios';

if (!process.stdin.isTTY) {
  console.error('Ejecuta este comando directamente en una terminal.');
  process.exit(1);
}

// Mientras se escribe la contraseña no se muestra nada en la pantalla.
let oculto = false;
const salida = new Writable({
  write(texto, _codificacion, listo) {
    if (!oculto) process.stdout.write(texto);
    listo();
  },
});
const rl = createInterface({ input: process.stdin, output: salida, terminal: true });

async function preguntarClave(texto: string): Promise<string> {
  process.stdout.write(texto);
  oculto = true;
  const clave = await rl.question('');
  oculto = false;
  process.stdout.write('\n');
  return clave;
}

try {
  const usuario = await rl.question('Usuario (sin espacios, por ejemplo felipe): ');
  const nombre = await rl.question('Nombre: ');
  const clave = await preguntarClave('Contraseña (no se verá al escribir): ');
  if (clave !== (await preguntarClave('Repite la contraseña: '))) {
    throw new Error('Las contraseñas no coinciden. No se guardó nada.');
  }
  const resultado = await guardarAdmin(usuario, nombre, clave);
  console.log(`Listo: administrador ${resultado}. Ya puedes entrar al sistema.`);
  process.exit(0);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
