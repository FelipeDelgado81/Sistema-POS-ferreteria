import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

// Para los comandos que hacen preguntas en la terminal.
export function abrirTerminal() {
  if (!process.stdin.isTTY) throw new Error('Ejecuta este comando directamente en una terminal.');

  // Mientras se escribe una contraseña no se muestra nada en la pantalla.
  let oculto = false;
  const salida = new Writable({
    write(texto, _codificacion, listo) {
      if (!oculto) process.stdout.write(texto);
      listo();
    },
  });
  const rl = createInterface({ input: process.stdin, output: salida, terminal: true });

  return {
    preguntar: (texto: string) => rl.question(texto),
    preguntarClave: async (texto: string) => {
      process.stdout.write(texto);
      oculto = true;
      const clave = await rl.question('');
      oculto = false;
      process.stdout.write('\n');
      return clave;
    },
    cerrar: () => rl.close(),
  };
}
