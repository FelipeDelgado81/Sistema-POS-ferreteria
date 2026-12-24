import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { avisoRespaldo, leerEstado } from '../lib/respaldo';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/', (_req, res) => {
  res.status(200).json({ aviso: avisoRespaldo(leerEstado()) });
});

export default router;
