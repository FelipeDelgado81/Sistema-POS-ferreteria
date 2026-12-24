import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { avisosBoleta, marcarNotaCredito, type EstadoBoletas } from '../lib/boleta/avisos';
import { emitirDeNuevo } from '../lib/boleta/cola';
import { opcionesBoleta } from '../lib/boleta/programar';
import { asyncHandler, createHttpError } from '../lib/http';

const router = Router();

const APAGADA: EstadoBoletas = { activa: false, avisos: [], rechazadas: [], notas: [] };

router.get(
  '/',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const opciones = opcionesBoleta();
    res.status(200).json(opciones ? await avisosBoleta(opciones) : APAGADA);
  }),
);

// La nota de crédito se hace en el sitio del SII; aquí solo se anota que ya está.
router.post(
  '/:id/nota-credito',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const monto = req.body?.monto;
    if (!Number.isFinite(monto)) throw createHttpError(400, 'El monto de la nota de crédito no es válido');
    if (!(await marcarNotaCredito(String(req.params.id), monto))) {
      throw createHttpError(400, 'El monto cambió. Revisa el aviso de nuevo');
    }
    res.status(200).json({ ok: true });
  }),
);

router.post(
  '/:id/emitir-de-nuevo',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!(await emitirDeNuevo(String(req.params.id)))) throw createHttpError(400, 'Esa boleta ya no está rechazada');
    res.status(200).json({ ok: true });
  }),
);

export default router;
