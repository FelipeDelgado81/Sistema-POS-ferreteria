import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { CANTIDAD_INVALIDA, esCantidad } from '../lib/cantidades';
import { consultar } from '../lib/db';
import { esFechaValida, fechaChile } from '../lib/fechas';
import { asyncHandler, createHttpError } from '../lib/http';

const router = Router();

type Row = Record<string, any>;
type Payload = Record<string, any>;

const MAX_INGRESOS = 20;

const ULTIMOS_INGRESOS = `
  select
    c.*,
    p.razon_social as proveedor,
    coalesce(
      (
        select json_agg(json_build_object(
          'productoId', d.producto_id,
          'productoNombre', pr.nombre,
          'unidad', pr.unidad,
          'cantidad', d.cantidad,
          'costoUnitario', d.costo_unitario,
          'total', d.total
        ) order by pr.nombre)
        from detalle_compras d
        join productos pr on pr.id = d.producto_id
        where d.compra_id = c.id
      ),
      '[]'
    ) as items
  from compras c
  left join proveedores p on p.id = c.proveedor_id
  order by c.created_at desc, c.id
  limit $1
`;

function mapIngresoFromDb(row: Row) {
  return {
    id: row.id,
    proveedorId: row.proveedor_id ?? null,
    proveedorNombre: row.proveedor ?? 'Proveedor eliminado',
    fecha: fechaChile(new Date(row.fecha)),
    numeroDocumento: row.numero_documento || '',
    notas: row.notas || '',
    total: Number(row.total),
    items: row.items,
  };
}

function validateIngresoPayload(payload: Payload): void {
  if (!payload?.proveedorId) {
    throw createHttpError(400, 'El proveedor es obligatorio');
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw createHttpError(400, 'El ingreso debe tener al menos un producto');
  }
  if (payload.fecha && !esFechaValida(payload.fecha)) {
    throw createHttpError(400, 'La fecha del ingreso no es válida');
  }

  for (const item of payload.items) {
    if (!item?.productoId) throw createHttpError(400, 'Cada item debe tener productoId');
    if (!esCantidad(item.cantidad)) {
      throw createHttpError(400, CANTIDAD_INVALIDA);
    }
    if (!Number.isFinite(item.costoUnitario) || item.costoUnitario < 0) {
      throw createHttpError(400, 'El costo unitario debe ser un monto válido');
    }
  }
}

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const ingresos = await consultar(ULTIMOS_INGRESOS, [MAX_INGRESOS]);
    res.status(200).json(ingresos.map(mapIngresoFromDb));
  }),
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const payload: Payload = req.body;
    validateIngresoPayload(payload);

    const items = payload.items.map((item: Payload) => ({
      producto_id: item.productoId,
      cantidad: item.cantidad,
      costo_unitario: item.costoUnitario,
    }));

    const [{ id }] = await consultar('select registrar_ingreso($1, $2, $3, $4, $5) as id', [
      payload.proveedorId,
      JSON.stringify(items),
      payload.fecha || null,
      String(payload.numeroDocumento || '').trim(),
      String(payload.notas || '').trim(),
    ]);

    res.status(201).json({ id });
  }),
);

export default router;
