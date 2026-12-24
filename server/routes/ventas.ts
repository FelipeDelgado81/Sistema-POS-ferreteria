import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { CANTIDAD_INVALIDA, esCantidad } from '../lib/cantidades';
import { consultar, consultarUna, enTransaccion } from '../lib/db';
import { esFechaValida, finDiaChile, inicioDiaChile } from '../lib/fechas';
import { asyncHandler, createHttpError } from '../lib/http';
import { leerTexto } from '../lib/limites';

const router = Router();

type Payload = Record<string, any>;
type Row = Record<string, any>;

function validateVentaPayload(payload: Payload): void {
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw createHttpError(400, 'La venta debe tener al menos un producto');
  }

  const mediosPago = ['efectivo', 'tarjeta', 'transferencia', 'fiado', 'mixto'];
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
    if (!esCantidad(item.cantidad)) {
      throw createHttpError(400, CANTIDAD_INVALIDA);
    }
  }

  // En líneas separadas, cada una se redondearía por su lado: muchas de 0,001 no costarían nada.
  if (new Set(payload.items.map((item: Payload) => item.productoId)).size < payload.items.length) {
    throw createHttpError(400, 'Hay un producto repetido en la venta');
  }

  // PostgreSQL acepta NaN como número: un descuento NaN dejaría el total en 0.
  for (const monto of [payload.descuentoValor, payload.montoRecibido, payload.montoTarjeta, payload.totalEsperado]) {
    if (monto != null && !Number.isFinite(Number(monto))) {
      throw createHttpError(400, 'Los montos de la venta deben ser números válidos');
    }
  }
}

// Un vendedor no descuenta, pero sí cobra el descuento que un administrador dejó en
// una cotización: mientras valga, y si el cliente se lleva al menos todo lo cotizado. Lo que
// agregue se cobra completo (ver `procesar_venta`).
async function descuentoCotizado(payload: Payload): Promise<boolean> {
  if (!payload.cotizacionId) return false;
  const items = payload.items.map((item: Payload) => ({ producto_id: item.productoId, cantidad: item.cantidad }));
  const filas = await consultar(
    `select 1
     from cotizaciones c
     where c.id = $1 and c.descuento_tipo = $2 and c.descuento_valor = $3 and c.tipo_precio = $4
       and c.vence >= (now() at time zone 'America/Santiago')::date
       and not exists (
         select 1 from detalle_cotizaciones d
         where d.cotizacion_id = c.id and d.cantidad > coalesce((
           select sum(i.cantidad)
           from jsonb_to_recordset($5::jsonb) as i(producto_id uuid, cantidad numeric)
           where i.producto_id = d.producto_id
         ), 0)
       )`,
    [payload.cotizacionId, payload.descuentoTipo, Number(payload.descuentoValor), payload.tipoPrecio, JSON.stringify(items)],
  );
  return filas.length > 0;
}

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const payload = req.body;
    validateVentaPayload(payload);

    if (Number(payload.descuentoValor || 0) !== 0 && req.user?.role !== 'admin' && !(await descuentoCotizado(payload))) {
      throw createHttpError(
        403,
        payload.cotizacionId
          ? 'El descuento es por la cotización completa. Solo un administrador puede cambiarlo'
          : 'Solo un administrador puede aplicar descuentos',
      );
    }

    const items = payload.items.map((item: Payload) => ({
      producto_id: item.productoId,
      cantidad: item.cantidad,
      sin_stock: item.sinStock === true,
    }));

    const [{ id }] = await consultar(
      'select procesar_venta($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) as id',
      [
        JSON.stringify(items),
        payload.medioPago,
        payload.tipoPrecio,
        payload.descuentoTipo || 'none',
        Number(payload.descuentoValor || 0),
        payload.clienteId || null,
        payload.montoRecibido != null ? Number(payload.montoRecibido) : null,
        payload.totalEsperado != null ? Number(payload.totalEsperado) : null,
        req.user?.id,
        req.user?.name,
        payload.montoTarjeta != null ? Number(payload.montoTarjeta) : null,
        payload.cotizacionId || null,
      ],
    );

    res.status(201).json({ id });
  }),
);

const SELECT_VENTAS = `
  select v.*, c.razon_social as cliente_nombre, c.rut as cliente_rut
  from ventas v
  left join clientes c on c.id = v.cliente_id
`;

function mapVentaListFromDb(row: Row) {
  return {
    id: row.id,
    fecha: row.fecha,
    clienteNombre: row.cliente_nombre,
    subtotal: Number(row.subtotal),
    descuentoMonto: Number(row.descuento_monto),
    total: Number(row.total),
    devuelto: Number(row.devuelto),
    medioPago: row.medio_pago,
    pagoEfectivo: Number(row.pago_efectivo),
    estado: row.estado,
    numeroDte: row.numero_dte ?? null,
    vendedorNombre: row.usuario_nombre ?? null,
  };
}

export async function buscarVenta(id: unknown) {
  const row = await consultarUna(`${SELECT_VENTAS} where v.id = $1`, [id], 'Venta no encontrada');
  const items = await consultar(
    `select d.*, p.nombre, p.codigo_barra, p.unidad
     from detalle_ventas d
     join productos p on p.id = d.producto_id
     where d.venta_id = $1
     order by p.nombre, d.id`,
    [id],
  );
  // Las de una venta anulada no tienen productos: se anuló completa.
  const devoluciones = await consultar(
    `select d.*, json_agg(
       json_build_object('productoNombre', p.nombre, 'unidad', p.unidad, 'cantidad', dd.cantidad) order by p.nombre
     ) as items
     from devoluciones d
     join detalle_devoluciones dd on dd.devolucion_id = d.id
     join detalle_ventas dv on dv.id = dd.detalle_venta_id
     join productos p on p.id = dv.producto_id
     where d.venta_id = $1
     group by d.id
     order by d.fecha, d.id`,
    [id],
  );
  const abonos = await consultar(
    'select distinct a.medio_pago from abonos_fiados a join fiados f on f.id = a.fiado_id where f.venta_id = $1 and a.anulado_at is null',
    [id],
  );
  const entroPor = (medio: string) =>
    row.medio_pago === medio || (medio === 'tarjeta' && row.medio_pago === 'mixto') || abonos.some((a) => a.medio_pago === medio);

  return {
    ...mapVentaListFromDb(row),
    clienteRut: row.cliente_rut,
    descuentoTipo: row.descuento_tipo,
    descuentoValor: Number(row.descuento_valor),
    montoRecibido: row.monto_recibido != null ? Number(row.monto_recibido) : null,
    pagoTarjeta: Number(row.pago_tarjeta),
    redondeo: Number(row.redondeo),
    vuelto: row.vuelto != null ? Number(row.vuelto) : null,
    // Por dónde se le puede devolver la plata al cliente.
    mediosDevolucion: ['efectivo', ...['tarjeta', 'transferencia'].filter(entroPor)],
    devoluciones: devoluciones.map((d) => ({
      id: d.id,
      fecha: d.fecha,
      motivo: d.motivo,
      usuario: d.usuario_nombre,
      monto: Number(d.monto),
      efectivo: Number(d.monto_efectivo),
      otro: Number(d.monto_otro),
      medioOtro: d.medio_otro,
      deuda: Number(d.monto_deuda),
      items: d.items,
    })),
    items: items.map((d) => ({
      id: d.id,
      productoId: d.producto_id,
      productoNombre: d.nombre,
      codigo: d.codigo_barra,
      unidad: d.unidad,
      cantidad: Number(d.cantidad),
      cantidadDevuelta: Number(d.cantidad_devuelta),
      precioUnitario: Number(d.precio_unitario),
      total: Number(d.total),
    })),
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

    const ventas = await consultar(
      `${SELECT_VENTAS}
       where ($1::timestamptz is null or v.fecha >= $1)
         and ($2::timestamptz is null or v.fecha < $2)
         and ($3::text is null or v.medio_pago = $3)
         and ($4::text is null or v.estado = $4)
       order by v.fecha desc, v.id
       limit 200`,
      [desde ? inicioDiaChile(desde) : null, hasta ? finDiaChile(hasta) : null, medioPago || null, estado || null],
    );
    res.status(200).json(ventas.map(mapVentaListFromDb));
  }),
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(200).json(await buscarVenta(req.params.id));
  }),
);

router.post(
  '/:id/anular',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const motivo = leerTexto(req.body?.motivo);

    await consultar('select anular_venta($1, $2, $3, $4, $5)', [
      req.params.id,
      motivo,
      req.user?.id,
      req.user?.name,
      req.body?.devolverEfectivo !== false,
    ]);

    res.status(200).json(await buscarVenta(req.params.id));
  }),
);

function leerDevolucion(payload: Payload): [string, string] {
  if (!Array.isArray(payload?.items) || payload.items.length === 0) {
    throw createHttpError(400, 'Elige al menos un producto para devolver');
  }
  if (!payload.items.every((item: Payload) => esCantidad(item.cantidad))) {
    throw createHttpError(400, CANTIDAD_INVALIDA);
  }
  if (!['efectivo', 'tarjeta', 'transferencia'].includes(payload.medio)) {
    throw createHttpError(400, 'Se devuelve en efectivo, a la tarjeta o por transferencia');
  }
  const items = payload.items.map((item: Payload) => ({ detalle_id: item.detalleId, cantidad: item.cantidad }));
  return [JSON.stringify(items), payload.medio];
}

const MONTOS = ['monto', 'efectivo', 'otro', 'deuda'] as const;

async function calcularDevolucion(ventaId: unknown, pedido: [string, string]) {
  const [fila] = await consultar('select * from calcular_devolucion($1, $2, $3)', [ventaId, ...pedido]);
  return Object.fromEntries(MONTOS.map((campo) => [campo, Number(fila[campo])]));
}

// Cuánto hay que devolver, para mostrarlo antes de confirmar. No guarda nada.
router.post(
  '/:id/devolver/calcular',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    res.status(200).json(await calcularDevolucion(req.params.id, leerDevolucion(req.body)));
  }),
);

router.post(
  '/:id/devolver',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const pedido = leerDevolucion(req.body);
    const motivo = leerTexto(req.body.motivo);
    // Lo que mostró la pantalla: es la plata que se va a entregar.
    const esperado = req.body.esperado as Payload | undefined;

    await enTransaccion(async () => {
      if (esperado) {
        await consultar('select 1 from ventas where id = $1 for update', [id]);
        const montos = await calcularDevolucion(id, pedido);
        if (MONTOS.some((campo) => montos[campo] !== esperado[campo])) {
          throw createHttpError(409, 'Los montos cambiaron mientras tanto. Revísalos antes de confirmar');
        }
      }
      await consultar('select devolver_productos($1, $2, $3, $4, $5, $6)', [
        id, ...pedido, motivo, req.user?.id, req.user?.name,
      ]);
    });
    res.status(200).json(await buscarVenta(req.params.id));
  }),
);

export default router;
