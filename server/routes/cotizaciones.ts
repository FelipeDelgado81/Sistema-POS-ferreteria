import { Router } from 'express';
import { requireAuth } from '../lib/auth';
import { CANTIDAD_INVALIDA, esCantidad } from '../lib/cantidades';
import { consultar, consultarUna } from '../lib/db';
import { esFechaValida, fechaChile, sumarDias } from '../lib/fechas';
import { asyncHandler, createHttpError } from '../lib/http';

const router = Router();

type Payload = Record<string, any>;
type Row = Record<string, any>;

// Más tiempo sería congelar los precios.
const DIAS_MAXIMOS = 90;

// `venta_id` queda vacío si la venta se anuló: la cotización se puede volver a usar.
const SELECT_COTIZACIONES = `
  select * from (
    select c.*, c.vence::text as vence_dia, v.id as vendida_en,
      cl.razon_social as cliente_nombre, cl.rut as cliente_rut, cl.telefono as cliente_telefono,
      case
        when v.id is not null then 'vendida'
        when c.vence < (now() at time zone 'America/Santiago')::date then 'vencida'
        else 'vigente'
      end as estado
    from cotizaciones c
    left join clientes cl on cl.id = c.cliente_id
    left join ventas v on v.id = c.venta_id and v.estado = 'completada'
  ) c
`;

function mapCotizacionFromDb(row: Row) {
  return {
    id: row.id,
    numero: row.numero,
    fecha: row.fecha,
    vence: row.vence_dia,
    estado: row.estado,
    clienteId: row.cliente_id,
    clienteNombre: row.cliente_nombre,
    total: Number(row.total),
    vendedorNombre: row.usuario_nombre,
    ventaId: row.vendida_en,
  };
}

async function buscarCotizacion(id: unknown) {
  const row = await consultarUna(`${SELECT_COTIZACIONES} where c.id = $1`, [id], 'Cotización no encontrada');
  const items = await consultar(
    `select d.*, case $2 when 'mayorista' then p.precio_venta_mayorista else p.precio_venta_minorista end as precio_hoy
     from detalle_cotizaciones d
     left join productos p on p.id = d.producto_id and p.activo
     where d.cotizacion_id = $1
     order by d.orden`,
    [id, row.tipo_precio],
  );

  return {
    ...mapCotizacionFromDb(row),
    clienteRut: row.cliente_rut,
    tipoPrecio: row.tipo_precio,
    subtotal: Number(row.subtotal),
    descuentoTipo: row.descuento_tipo,
    descuentoValor: Number(row.descuento_valor),
    descuentoMonto: Number(row.descuento_monto),
    items: items.map((d) => ({
      productoId: d.producto_id,
      nombre: d.nombre,
      unidad: d.unidad,
      cantidad: Number(d.cantidad),
      precioUnitario: Number(d.precio_unitario),
      // Vacío si el producto ya no se vende.
      precioHoy: d.precio_hoy != null ? Number(d.precio_hoy) : null,
      total: Number(d.total),
    })),
  };
}

function validarCotizacion(payload: Payload): void {
  if (!Array.isArray(payload?.items) || payload.items.length === 0) {
    throw createHttpError(400, 'La cotización debe tener al menos un producto');
  }
  for (const item of payload.items) {
    if (!item?.productoId) throw createHttpError(400, 'Cada item debe tener productoId');
    if (!esCantidad(item.cantidad)) throw createHttpError(400, CANTIDAD_INVALIDA);
  }
  if (new Set(payload.items.map((item: Payload) => item.productoId)).size < payload.items.length) {
    throw createHttpError(400, 'Hay un producto repetido en la cotización');
  }
  if (!['minorista', 'mayorista'].includes(payload.tipoPrecio)) {
    throw createHttpError(400, 'El tipo de precio debe ser minorista o mayorista');
  }
  if (!esFechaValida(payload.vence)) throw createHttpError(400, 'La fecha de vencimiento no es válida');
  if (payload.vence > sumarDias(fechaChile(), DIAS_MAXIMOS)) {
    throw createHttpError(400, `Una cotización puede valer hasta ${DIAS_MAXIMOS} días`);
  }
  // PostgreSQL acepta NaN como número.
  for (const monto of [payload.descuentoValor, payload.totalEsperado]) {
    if (monto != null && !Number.isFinite(Number(monto))) {
      throw createHttpError(400, 'Los montos de la cotización deben ser números válidos');
    }
  }
}

router.use(requireAuth);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const payload = req.body;
    validarCotizacion(payload);

    if (Number(payload.descuentoValor || 0) !== 0 && req.user?.role !== 'admin') {
      throw createHttpError(403, 'Solo un administrador puede aplicar descuentos');
    }

    const items = payload.items.map((item: Payload) => ({ producto_id: item.productoId, cantidad: item.cantidad }));
    const [{ id }] = await consultar('select crear_cotizacion($1, $2, $3, $4, $5, $6, $7, $8, $9) as id', [
      JSON.stringify(items),
      payload.tipoPrecio,
      payload.vence,
      payload.descuentoTipo || 'none',
      Number(payload.descuentoValor || 0),
      payload.clienteId || null,
      payload.totalEsperado != null ? Number(payload.totalEsperado) : null,
      req.user?.id,
      req.user?.name,
    ]);

    res.status(201).json(await buscarCotizacion(id));
  }),
);

const sinTildes = (texto: string) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const buscar = String(req.query.buscar || '').trim();
    // Un número corto es el de la cotización; uno largo puede ser un teléfono.
    const [, numero] = /^(?:n[°º]|#)?\s*(\d{1,6})$/i.exec(buscar) ?? [];
    const palabras = numero ? [] : sinTildes(buscar).split(/\s+/).filter(Boolean);

    const cotizaciones = await consultar(
      `${SELECT_COTIZACIONES}
       where ($1::int is null or c.numero = $1)
         and not exists (
           select 1 from unnest($2::text[]) as palabra
           where strpos(
             translate(lower(concat_ws(' ', c.cliente_nombre, c.cliente_rut, c.cliente_telefono)),
                       'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun'),
             palabra) = 0
         )
         and ($3::text is null or c.estado = $3)
       order by c.numero desc
       limit 200`,
      [numero ? Number(numero) : null, palabras, req.query.estado || null],
    );
    res.status(200).json(cotizaciones.map(mapCotizacionFromDb));
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.status(200).json(await buscarCotizacion(req.params.id));
  }),
);

export default router;
