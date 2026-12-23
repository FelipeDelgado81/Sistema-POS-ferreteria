import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { asyncHandler, createHttpError } from '../lib/http';
import { getSupabaseAdmin, unwrapSupabaseResult } from '../lib/supabase';

const router = Router();

type Row = Record<string, any>;
type Payload = Record<string, any>;

const MAX_INGRESOS = 20;

const INGRESOS_SELECT = `
  id,
  proveedor_id,
  fecha,
  numero_documento,
  notas,
  total,
  proveedores(razon_social),
  detalle_compras(
    producto_id,
    cantidad,
    costo_unitario,
    total,
    productos(nombre)
  )
`;

// Día (YYYY-MM-DD) en la zona horaria de la ferretería.
const formatoFechaChile = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Santiago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function mapIngresoFromDb(row: Row) {
  return {
    id: row.id,
    proveedorId: row.proveedor_id ?? null,
    proveedorNombre: row.proveedores?.razon_social ?? 'Proveedor eliminado',
    fecha: formatoFechaChile.format(new Date(row.fecha)),
    numeroDocumento: row.numero_documento || '',
    notas: row.notas || '',
    total: Number(row.total),
    items: (row.detalle_compras || []).map((d: Row) => ({
      productoId: d.producto_id,
      productoNombre: d.productos?.nombre ?? 'Producto eliminado',
      cantidad: d.cantidad,
      costoUnitario: Number(d.costo_unitario),
      total: Number(d.total),
    })),
  };
}

function esFechaValida(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const fecha = new Date(`${value}T00:00:00Z`);
  // Comparar de vuelta descarta días inexistentes, como el 31 de febrero.
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === value;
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
    if (!Number.isInteger(item.cantidad) || item.cantidad < 1) {
      throw createHttpError(400, 'La cantidad debe ser un entero positivo');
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
    const ingresos = unwrapSupabaseResult(
      await getSupabaseAdmin()
        .from('compras')
        .select(INGRESOS_SELECT)
        .order('created_at', { ascending: false })
        .limit(MAX_INGRESOS),
    ) as Row[];

    res.status(200).json(ingresos.map(mapIngresoFromDb));
  }),
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const payload: Payload = req.body;
    validateIngresoPayload(payload);

    const ingresoId = unwrapSupabaseResult(
      await getSupabaseAdmin().rpc('registrar_ingreso', {
        p_proveedor_id: payload.proveedorId,
        p_items: payload.items.map((item: Payload) => ({
          producto_id: item.productoId,
          cantidad: item.cantidad,
          costo_unitario: item.costoUnitario,
        })),
        p_fecha: payload.fecha || null,
        p_numero_documento: String(payload.numeroDocumento || '').trim() || null,
        p_notas: String(payload.notas || '').trim() || null,
      }),
    );

    res.status(201).json({ id: ingresoId });
  }),
);

export default router;
