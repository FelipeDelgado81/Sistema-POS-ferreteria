// Uso: npm run crear-admin
// Crea un administrador, o le cambia la contraseña si ya existe.
// Con `-- --si-falta` no hace nada si ya hay un administrador activo.
import { consultar } from './lib/db';
import { abrirTerminal } from './lib/terminal';
import { guardarAdmin } from './lib/usuarios';

try {
  if (process.argv.includes('--si-falta')) {
    const [admin] = await consultar("select 1 from usuarios where rol = 'admin' and activo limit 1");
    if (admin) process.exit(0);
    console.log('Crea tu usuario administrador.');
  }

  const terminal = abrirTerminal();
  const usuario = await terminal.preguntar('Usuario (sin espacios, por ejemplo felipe): ');
  const nombre = await terminal.preguntar('Nombre: ');
  const clave = await terminal.preguntarClave('Contraseña (no se verá al escribir): ');
  if (clave !== (await terminal.preguntarClave('Repite la contraseña: '))) {
    throw new Error('Las contraseñas no coinciden. No se guardó nada.');
  }
  const resultado = await guardarAdmin(usuario, nombre, clave);
  console.log(`Listo: administrador ${resultado}. Ya puedes entrar al sistema.`);
  process.exit(0);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
