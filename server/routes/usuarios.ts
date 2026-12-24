import { Router } from 'express';
import { huellaDeSesion, requireAdmin, requireAuth } from '../lib/auth';
import { consultar, consultarUna } from '../lib/db';
import { asyncHandler, createHttpError } from '../lib/http';
import { normalizarUsuario, ROLES, validarNombre, validarUsuario, validarYHashear } from '../lib/usuarios';

const router = Router();

const COLUMNAS = 'id, usuario, nombre, rol, activo';

function validarRol(rol: unknown): void {
  if (!ROLES.includes(rol as string)) {
    throw createHttpError(400, 'El rol debe ser administrador o vendedor');
  }
}

router.use(requireAuth, requireAdmin);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.status(200).json(await consultar(`select ${COLUMNAS} from usuarios order by nombre, id`));
  }),
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { rol, password } = req.body ?? {};
    const usuario = normalizarUsuario(req.body?.usuario);
    validarUsuario(usuario);
    const nombre = validarNombre(req.body?.nombre);
    validarRol(rol);

    const [creado] = await consultar(
      `insert into usuarios (usuario, nombre, rol, password_hash) values ($1, $2, $3, $4) returning ${COLUMNAS}`,
      [usuario, nombre, rol, await validarYHashear(password)],
    );
    res.status(201).json(creado);
  }),
);

// No se borran usuarios: se desactivan, para no perder quién hizo cada venta.
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { rol, password } = req.body ?? {};
    const activo = req.body?.activo !== false;
    const nombre = validarNombre(req.body?.nombre);
    validarRol(rol);

    if (id === req.user!.id && (rol !== 'admin' || !activo)) {
      throw createHttpError(400, 'No puedes quitarte el acceso de administrador a ti mismo');
    }

    const hash = password ? await validarYHashear(password) : null;
    const editado = await consultarUna(
      `update usuarios
       set nombre = $2, rol = $3, activo = $4, password_hash = coalesce($5, password_hash)
       where id = $1
       returning ${COLUMNAS}`,
      [id, nombre, rol, activo, hash],
      'Usuario no encontrado',
    );

    // Con otra contraseña o sin acceso, se cierran sus sesiones, salvo la de quien edita.
    if (hash || !activo) {
      await consultar('delete from sesiones where usuario_id = $1 and token_hash <> $2', [id, huellaDeSesion(req)]);
    }
    res.status(200).json(editado);
  }),
);

export default router;
