import { Router } from 'express';
import { requireAuth } from '../lib/auth';
import { consultar, consultarUna } from '../lib/db';
import { asyncHandler, createHttpError } from '../lib/http';

const router = Router();

type Row = Record<string, any>;

const SELECT_FIADOS = `
  select
    f.*,
    v.total as monto_original,
    (select coalesce(sum(d.monto_deuda), 0) from devoluciones d where d.venta_id = f.venta_id) as devuelto,
    coalesce(
      (
        select json_agg(
          json_build_object('id', a.id, 'monto', a.monto, 'fecha', a.fecha, 'notas', a.notas, 'medioPago', a.medio_pago)
          order by a.fecha desc, a.id
        )
        from abonos_fiados a
        where a.fiado_id = f.id
      ),
      '[]'
    ) as abonos
  from fiados f
  left join ventas v on v.id = f.venta_id
`;

function mapFiadoFromDb(row: Row) {
  return {
    id: row.id,
    ventaId: row.venta_id,
    clienteId: row.cliente_id,
    montoOriginal: row.monto_original != null ? Number(row.monto_original) : null,
    // Lo que bajó la deuda por devolver productos.
    devuelto: Number(row.devuelto),
    saldoPendiente: Number(row.saldo_pendiente),
    estado: row.estado,
    fecha: row.fecha,
    abonos: row.abonos,
  };
}

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { clienteId, estado } = req.query as Record<string, string>;

    const fiados = await consultar(
      `${SELECT_FIADOS}
       where ($1::uuid is null or f.cliente_id = $1)
         and ($2::text is null or f.estado = $2)
       order by f.fecha desc, f.id`,
      [clienteId || null, estado || null],
    );
    res.status(200).json(fiados.map(mapFiadoFromDb));
  }),
);

router.post(
  '/:id/abonos',
  asyncHandler(async (req, res) => {
    const monto = Number(req.body?.monto);
    if (!Number.isFinite(monto) || monto <= 0) {
      throw createHttpError(400, 'El monto del abono debe ser mayor a cero');
    }

    const medioPago = req.body?.medioPago ?? 'efectivo';
    if (!['efectivo', 'tarjeta', 'transferencia'].includes(medioPago)) {
      throw createHttpError(400, 'El abono se paga con efectivo, tarjeta o transferencia');
    }

    const notas = String(req.body?.notas || '').trim() || null;

    await consultar('select registrar_abono($1, $2, $3, $4, $5)', [
      req.params.id,
      monto,
      notas,
      req.user?.name,
      medioPago,
    ]);

    const fiado = await consultarUna(`${SELECT_FIADOS} where f.id = $1`, [req.params.id], 'Fiado no encontrado');

    res.status(201).json(mapFiadoFromDb(fiado));
  }),
);

export default router;
