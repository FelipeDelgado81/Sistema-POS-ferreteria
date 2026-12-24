import { Router } from 'express';
import { requireAuth } from '../lib/auth';
import { consultar } from '../lib/db';
import { etiquetaDia, fechaChile, inicioDiaChile, sumarDias } from '../lib/fechas';
import { asyncHandler } from '../lib/http';

const router = Router();

router.use(requireAuth);

const DAY_MS = 24 * 60 * 60 * 1000;

// Porcentaje de variación entre dos periodos, redondeado a un decimal.
function trendPercent(actual: number, anterior: number): number | null {
  if (anterior === 0) return actual > 0 ? 100 : null;
  return Math.round(((actual - anterior) / anterior) * 1000) / 10;
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const hoy = fechaChile(now);
    // 14 días, del más antiguo a hoy: la semana actual y la anterior.
    const fechas = Array.from({ length: 14 }, (_, i) => sumarDias(hoy, i - 13));

    const [ventas, [conteos], topProductos] = await Promise.all([
      consultar(
        `select (fecha at time zone 'America/Santiago')::date::text as dia, sum(total - devuelto) as total
         from ventas
         where estado = 'completada' and fecha >= $1
         group by 1`,
        [inicioDiaChile(fechas[0])],
      ),
      consultar(
        `select
           (select count(*) from productos where activo and stock <= stock_minimo) as bajo_stock,
           (select count(*) from clientes where created_at >= $1) as clientes_nuevos`,
        [inicioDiaChile(`${hoy.slice(0, 7)}-01`)],
      ),
      consultar(
        `select p.nombre, p.unidad, sum(d.cantidad - d.cantidad_devuelta) as cantidad, sum(d.total - d.total_devuelto) as total
         from detalle_ventas d
         join ventas v on v.id = d.venta_id
         join productos p on p.id = d.producto_id
         where v.estado = 'completada' and v.fecha >= $1 and d.cantidad > d.cantidad_devuelta
         group by p.id
         order by sum(d.cantidad - d.cantidad_devuelta) desc, p.nombre
         limit 5`,
        [new Date(now.getTime() - 30 * DAY_MS)],
      ),
    ]);

    const totalPorDia = new Map(ventas.map((v) => [v.dia, Number(v.total)]));
    const dias = fechas.map((fecha) => ({ name: etiquetaDia(fecha), total: totalPorDia.get(fecha) ?? 0 }));
    const sumar = (lista: typeof dias) => lista.reduce((suma, d) => suma + d.total, 0);
    const ventasHoy = dias[13].total;

    res.status(200).json({
      ventasHoy,
      ventasHoyTrend: trendPercent(ventasHoy, dias[12].total),
      productosBajoStock: Number(conteos.bajo_stock),
      nuevosClientesMes: Number(conteos.clientes_nuevos),
      crecimientoSemanal: trendPercent(sumar(dias.slice(7)), sumar(dias.slice(0, 7))),
      ventasSemana: dias.slice(7),
      topProductos: topProductos.map((p) => ({
        nombre: p.nombre,
        unidad: p.unidad,
        cantidad: Number(p.cantidad),
        total: Number(p.total),
      })),
    });
  }),
);

export default router;
