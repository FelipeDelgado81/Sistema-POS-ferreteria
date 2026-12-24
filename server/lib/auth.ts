import type { Request, Response, NextFunction } from 'express';
import { getSupabaseAdmin } from './supabase';
import { createHttpError } from './http';

export interface AuthUser {
  id: string;
  email: string | undefined;
  role: 'admin' | 'seller';
  name: string | undefined;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;

    if (!token) {
      throw createHttpError(401, 'Token requerido');
    }

    const { data, error } = await getSupabaseAdmin().auth.getUser(token);

    if (error || !data?.user) {
      throw createHttpError(401, 'Token invalido o expirado');
    }

    const { user } = data;
    const role = user.app_metadata?.role;

    // Sin rol no hay acceso: Supabase puede permitir que cualquiera se registre.
    if (role !== 'admin' && role !== 'seller') {
      throw createHttpError(403, 'Tu usuario no tiene un rol asignado');
    }

    req.user = {
      id: user.id,
      email: user.email,
      role,
      name: (user.user_metadata?.name as string) ?? user.email,
    };

    next();
  } catch (err) {
    next(err);
  }
}

// Va siempre después de requireAuth.
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  next(req.user?.role === 'admin' ? undefined : createHttpError(403, 'Solo un administrador puede hacer esto'));
}
