import { createHash, randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { consultar } from './db';
import { createHttpError } from './http';

export interface AuthUser {
  id: string;
  usuario: string;
  name: string;
  role: 'admin' | 'seller';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const COOKIE = 'sesion';
// Alcanza para una jornada completa: hay que volver a entrar cada día.
const HORAS = 16;

const huella = (token: string) => createHash('sha256').update(token).digest('hex');

export function huellaDeSesion(req: Request): string | null {
  const token = /(?:^|;\s*)sesion=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  return token ? huella(token) : null;
}

const opcionesCookie = (req: Request) => ({
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: req.secure,
  path: '/api',
});

// `hash` es el de la contraseña que se comprobó. Si la cambiaron mientras tanto, no abre la
// sesión y responde false: el `for share` espera a que termine ese cambio.
export async function abrirSesion(req: Request, res: Response, usuarioId: string, hash: string): Promise<boolean> {
  const token = randomBytes(32).toString('base64url');
  await consultar('delete from sesiones where expira < now()');
  const abiertas = await consultar(
    `insert into sesiones (token_hash, usuario_id, expira)
     select $1, id, now() + make_interval(hours => $3)
     from usuarios
     where id = $2 and password_hash = $4 and activo
     for share
     returning 1`,
    [huella(token), usuarioId, HORAS, hash],
  );
  if (!abiertas.length) return false;
  res.cookie(COOKIE, token, { ...opcionesCookie(req), maxAge: HORAS * 60 * 60 * 1000 });
  return true;
}

export async function cerrarSesion(req: Request, res: Response): Promise<void> {
  await consultar('delete from sesiones where token_hash = $1', [huellaDeSesion(req)]);
  res.clearCookie(COOKIE, opcionesCookie(req));
}

// Consulta el usuario en cada pedido: un cambio de rol o una desactivación
// valen de inmediato.
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = huellaDeSesion(req);
    const [user] = token
      ? await consultar<AuthUser>(
          `select u.id, u.usuario, u.nombre as name, u.rol as role
           from sesiones s
           join usuarios u on u.id = s.usuario_id
           where s.token_hash = $1 and s.expira > now() and u.activo`,
          [token],
        )
      : [];
    if (!user) throw createHttpError(401, 'Inicia sesión para continuar');

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// Va siempre después de requireAuth.
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  next(req.user?.role === 'admin' ? undefined : createHttpError(403, 'Solo un administrador puede hacer esto'));
}
