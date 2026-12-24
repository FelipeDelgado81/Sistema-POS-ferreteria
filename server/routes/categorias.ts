import { Router } from 'express';
import { requireAuth } from '../lib/auth';
import { consultar } from '../lib/db';
import { asyncHandler } from '../lib/http';

const router = Router();

interface CategoriaRow {
  id: string;
  nombre: string;
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const categorias = await consultar<CategoriaRow>('select id, nombre from categorias order by nombre');

    res.status(200).json(categorias.map((row) => ({ id: row.id, name: row.nombre })));
  }),
);

export default router;
