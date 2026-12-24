import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { esFechaValida, finDiaChile, inicioDiaChile } from '../lib/fechas';
import { asyncHandler, createHttpError } from '../lib/http';
import { getSupabaseAdmin, unwrapSupabaseResult } from '../lib/supabase';

const router = Router();

type Payload = Record<string, any>;
type Row = Record<string, any>;

function validateVentaPayload(payload: Payload): void {
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw createHttpError(400, 'La venta debe tener al menos un producto');
  }

  const mediosPago = ['efectivo', 'tarjeta', 'fiado'];
  if (!mediosPago.includes(payload.medioPago)) {
    throw createHttpError(400, `Medio de pago inválido. Use: ${mediosPago.join(', ')}`);
  }

  if (payload.medioPago === 'fiado' && !payload.clienteId) {
    throw createHttpError(400, 'Una venta fiada necesita un cliente');
  }

  if (!['minorista', 'mayorista'].includes(payload.tipoPrecio)) {
    throw createHttpError(400, 'El tipo de precio debe ser minorista o mayorista');
  }

  for (const item of payload.items) {
    if (!item.productoId) throw createHttpError(400, 'Cada item debe tener productoId');
    if (!Number.isInteger(item.cantidad) || item.cantidad < 1) {
      throw createHttpError(400, 'La cantidad debe ser un entero positivo');
    }
  }
}

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const payload = req.body;
    validateVentaPayload(payload);

    if (Number(payload.descuentoValor || 0) !== 0 && req.user?.role !== 'admin') {
      throw createHttpError(403, 'Solo un administrador puede aplicar descuentos');
    }

    const items = payload.items.map((item: Payload) => ({
      producto_id: item.productoId,
      cantidad: item.cantidad,
    }));

    const ventaId = unwrapSupabaseResult(
      await getSupabaseAdmin().rpc('procesar_venta', {
        p_items: items,
        p_medio_pago: payload.medioPago,
        p_tipo_precio: payload.tipoPrecio,
        p_descuento_tipo: payload.descuentoTipo || 'none',
        p_descuento_valor: Number(payload.descuentoValor || 0),
        p_cliente_id: payload.clienteId || null,
        p_monto_recibido: payload.montoRecibido != null ? Number(payload.montoRecibido) : null,
        p_total_esperado: payload.totalEsperado != null ? Number(payload.totalEsperado) : null,
        p_usuario_id: req.user?.id,
        p_usuario_nombre: req.user?.name,
      }),
    );

    res.status(201).json({ id: ventaId });
  }),
);

const VENTA_LIST_SELECT = `
  id,
  fecha,
  subtotal,
  descuento_monto,
  total,
  medio_pago,
  estado,
  numero_dte,
  usuario_nombre,
  clientes(razon_social)
`;

const VENTA_DETALLE_SELECT = `
  id,
  fecha,
  subtotal,
  descuento_tipo,
  descuento_valor,
  descuento_monto,
  total,
  medio_pago,
  estado,
  monto_recibido,
  vuelto,
  numero_dte,
  usuario_nombre,
  clientes(razon_social, rut),
  detalle_ventas(
    producto_id,
    cantidad,
    precio_unitario,
    total,
    productos(nombre, codigo_barra)
  )
`;

function relacionUno(value: unknown): Row | null {
  if (Array.isArray(value)) return (value[0] as Row) ?? null;
  return (value as Row) ?? null;
}

function mapVentaListFromDb(row: Row) {
  const cliente = relacionUno(row.clientes);
  return {
    id: row.id,
    fecha: row.fecha,
    clienteNombre: cliente?.razon_social ?? null,
    subtotal: Number(row.subtotal),
    descuentoMonto: Number(row.descuento_monto),
    total: Number(row.total),
    medioPago: row.medio_pago,
    estado: row.estado,
    numeroDte: row.numero_dte ?? null,
    vendedorNombre: row.usuario_nombre ?? null,
  };
}

function mapVentaDetalleFromDb(row: Row) {
  const cliente = relacionUno(row.clientes);
  const items = (row.detalle_ventas || []).map((d: Row) => {
    const producto = relacionUno(d.productos);
    return {
      productoId: d.producto_id,
      productoNombre: producto?.nombre ?? 'Producto eliminado',
      codigo: producto?.codigo_barra ?? '',
      cantidad: d.cantidad,
      precioUnitario: Number(d.precio_unitario),
      total: Number(d.total),
    };
  });

  return {
    ...mapVentaListFromDb(row),
    clienteRut: cliente?.rut ?? null,
    descuentoTipo: row.descuento_tipo,
    descuentoValor: Number(row.descuento_valor),
    montoRecibido: row.monto_recibido != null ? Number(row.monto_recibido) : null,
    vuelto: row.vuelto != null ? Number(row.vuelto) : null,
    items,
  };
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { desde, hasta, medioPago, estado } = req.query as Record<string, string>;

    for (const fecha of [desde, hasta]) {
      if (fecha && !esFechaValida(fecha)) throw createHttpError(400, 'La fecha del filtro no es válida');
    }

    let query = getSupabaseAdmin()
      .from('ventas')
      .select(VENTA_LIST_SELECT)
      .order('fecha', { ascending: false })
      .limit(200);

    if (desde) query = query.gte('fecha', inicioDiaChile(desde));
    if (hasta) query = query.lt('fecha', finDiaChile(hasta));
    if (medioPago) query = query.eq('medio_pago', medioPago);
    if (estado) query = query.eq('estado', estado);

    const ventas = unwrapSupabaseResult(await query) as Row[];
    res.status(200).json(ventas.map(mapVentaListFromDb));
  }),
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const venta = unwrapSupabaseResult(
      await getSupabaseAdmin()
        .from('ventas')
        .select(VENTA_DETALLE_SELECT)
        .eq('id', req.params.id)
        .single(),
    ) as Row;

    res.status(200).json(mapVentaDetalleFromDb(venta));
  }),
);

router.post(
  '/:id/anular',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const motivo = String(req.body?.motivo || '').trim() || null;

    unwrapSupabaseResult(
      await getSupabaseAdmin().rpc('anular_venta', {
        p_venta_id: req.params.id,
        p_motivo: motivo,
        p_usuario_id: req.user?.id,
        p_usuario_nombre: req.user?.name,
      }),
    );

    const venta = unwrapSupabaseResult(
      await getSupabaseAdmin()
        .from('ventas')
        .select(VENTA_DETALLE_SELECT)
        .eq('id', req.params.id)
        .single(),
    ) as Row;

    res.status(200).json(mapVentaDetalleFromDb(venta));
  }),
);

export default router;
