import { Router } from 'express';
import { abrirSesion, cerrarSesion, requireAuth } from '../lib/auth';
import { hashearClave, verificarClave } from '../lib/claves';
import { consultar } from '../lib/db';
import { asyncHandler, createHttpError } from '../lib/http';
import { normalizarUsuario } from '../lib/usuarios';

const router = Router();

const MAX_INTENTOS = 5;
const ESPERA_MS = 60 * 1000;

// Fallos recientes por usuario. En memoria: se olvida al reiniciar la API.
const fallos = new Map<string, { cantidad: number; ultimo: number }>();

function anotarFallo(usuario: string): void {
  for (const [clave, { ultimo }] of fallos) {
    if (Date.now() - ultimo > ESPERA_MS) fallos.delete(clave);
  }
  fallos.set(usuario, { cantidad: (fallos.get(usuario)?.cantidad ?? 0) + 1, ultimo: Date.now() });
}

// Se verifica contra este hash cuando el usuario no existe, para que la
// respuesta tarde lo mismo y no revele qué usuarios hay.
const hashFicticio = hashearClave('usuario inexistente');

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const usuario = normalizarUsuario(req.body?.usuario);
    const clave = typeof req.body?.password === 'string' ? req.body.password : '';

    const previo = fallos.get(usuario);
    if (previo && previo.cantidad >= MAX_INTENTOS && Date.now() - previo.ultimo < ESPERA_MS) {
      throw createHttpError(429, 'Demasiados intentos. Espera un minuto y vuelve a probar');
    }
    // Se anota antes de verificar, para que varios pedidos a la vez no se salten el límite.
    anotarFallo(usuario);

    const [fila] = await consultar(
      'select id, usuario, nombre, rol, password_hash from usuarios where usuario = $1 and activo',
      [usuario],
    );
    const correcta = await verificarClave(clave, fila?.password_hash ?? (await hashFicticio));
    if (!fila || !correcta) throw createHttpError(401, 'Usuario o contraseña incorrectos');

    fallos.delete(usuario);
    await abrirSesion(req, res, fila.id);
    res.status(200).json({ id: fila.id, usuario: fila.usuario, nombre: fila.nombre, rol: fila.rol });
  }),
);

router.get('/', requireAuth, (req, res) => {
  const { id, usuario, name, role } = req.user!;
  res.status(200).json({ id, usuario, nombre: name, rol: role });
});

router.delete(
  '/',
  asyncHandler(async (req, res) => {
    await cerrarSesion(req, res);
    res.status(200).json({ success: true });
  }),
);

export default router;
