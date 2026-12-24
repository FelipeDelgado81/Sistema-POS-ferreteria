import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { asyncHandler } from '../lib/http';
import { calcularPanel } from '../lib/panel';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.status(200).json(await calcularPanel());
  }),
);

export default router;
