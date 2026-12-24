import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { consultar } from '../lib/db';
import { asyncHandler } from '../lib/http';
import { sinIva } from '../lib/iva';
import { parsePeriodo, resolvePeriodo } from '../lib/reportes';

const router = Router();

router.use(requireAuth);

// Lo devuelto se descuenta en la fecha de la venta, igual que una venta anulada.
// $1: desde. $2: formato de la clave. $3: claves del período.
const VENTAS_DEL_PERIODO = `
  with del_periodo as (
    select *
    from (
      select id, total - devuelto as total, (devuelto > 0 and devuelto = total) as devuelta, to_char(fecha at time zone 'America/Santiago', $2) as clave
      from ventas
      where estado = 'completada' and fecha >= $1
    ) v
    where clave = any($3::text[])
  )
`;

router.get(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { desdeIso, buckets, formato } = resolvePeriodo(parsePeriodo(req.query.periodo), new Date());
    const params = [desdeIso, formato, buckets.map((b) => b.key)];

    const [ventas, categorias] = await Promise.all([
      consultar(
        `${VENTAS_DEL_PERIODO}
         select clave, sum(total) as total, count(*) filter (where not devuelta) as cantidad
         from del_periodo
         group by clave`,
        params,
      ),
      consultar(
        `${VENTAS_DEL_PERIODO}
         select
           coalesce(c.nombre, 'Sin categoría') as name,
           sum(d.total - d.total_devuelto) as total,
           sum((d.cantidad - d.cantidad_devuelta) * d.precio_compra_unitario) as costo
         from del_periodo v
         join detalle_ventas d on d.venta_id = v.id
         join productos p on p.id = d.producto_id
         left join categorias c on c.id = p.categoria_id
         where d.cantidad > d.cantidad_devuelta
         group by 1
         order by 2 desc, 1`,
        params,
      ),
    ]);

    const totalPorClave = new Map(ventas.map((v) => [v.clave, Number(v.total)]));
    const ingresosBrutos = ventas.reduce((suma, v) => suma + Number(v.total), 0);
    const ventasSinIva = sinIva(ingresosBrutos);
    const costoMercaderia = categorias.reduce((suma, c) => suma + Number(c.costo), 0);
    const totalCategorias = categorias.reduce((suma, c) => suma + Number(c.total), 0);

    res.status(200).json({
      ingresosBrutos,
      ventasSinIva,
      costoMercaderia,
      margenBruto: ventasSinIva - costoMercaderia,
      clientesAtendidos: ventas.reduce((suma, v) => suma + Number(v.cantidad), 0),
      evolucionVentas: buckets.map((b) => ({ name: b.label, total: totalPorClave.get(b.key) ?? 0 })),
      ventasPorCategoria: categorias.map((c) => ({
        name: c.name,
        total: Number(c.total),
        value: totalCategorias > 0 ? Math.round((Number(c.total) / totalCategorias) * 100) : 0,
      })),
    });
  }),
);

export default router;
