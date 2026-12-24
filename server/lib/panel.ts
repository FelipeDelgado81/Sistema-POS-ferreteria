import type { PanelData } from '../../src/types';
import { consultar } from './db';
import { fechaChile, inicioDiaChile, sumarDias } from './fechas';
import { IVA, sinIva } from './iva';

export type Panel = PanelData;

const DIAS = 30;

type Row = Record<string, any>;

// Ventas completadas con su costo y su hora de Chile, sin lo devuelto. $1: ahora. Alcanza para
// comparar el mes en curso con el anterior completo.
const VENDIDO = `
  with ahora as (
    select $1::timestamptz at time zone 'America/Santiago' as local
  ),
  vendido as (
    select v.total - v.devuelto as total, (v.devuelto > 0 and v.devuelto = v.total) as devuelta,
           v.fecha at time zone 'America/Santiago' as local, d.costo
    from ventas v
    left join lateral (
      select sum((cantidad - cantidad_devuelta) * precio_compra_unitario) as costo
      from detalle_ventas
      where venta_id = v.id
    ) d on true
    where v.estado = 'completada' and v.fecha >= $1::timestamptz - interval '63 days'
  )
`;

const ganancia = (fila: Row) => sinIva(Number(fila.ventas)) - Math.round(Number(fila.costo));

// Sin ventas antes no hay con qué comparar.
const variacion = (actual: number, anterior: number) =>
  anterior === 0 ? null : Math.round(((actual - anterior) / anterior) * 100);

// Todo lo que muestra el panel del dueño. Lleva solo totales: ni nombres ni RUT de clientes.
export async function calcularPanel(ahora = new Date()): Promise<Panel> {
  const hoy = fechaChile(ahora);
  const inicioMes = inicioDiaChile(`${hoy.slice(0, 7)}-01`);

  const [periodos, porDia, medios, productos, [sinCosto], [fiados], [inventario], porReponer] = await Promise.all([
    // Se compara hasta la misma hora: a media mañana, un día completo siempre ganaría.
    consultar(
      `${VENDIDO}
       select p.nombre, count(*) filter (where not v.devuelta) as cantidad,
              coalesce(sum(v.total), 0) as ventas, coalesce(sum(v.costo), 0) as costo
       from ahora a
       cross join lateral (values
         ('hoy', date_trunc('day', a.local), a.local),
         ('hoyAntes', date_trunc('day', a.local) - interval '7 days', a.local - interval '7 days'),
         ('mes', date_trunc('month', a.local), a.local),
         ('mesAntes', date_trunc('month', a.local) - interval '1 month', a.local - interval '1 month')
       ) p (nombre, desde, hasta)
       left join vendido v on v.local between p.desde and p.hasta
       group by p.nombre`,
      [ahora],
    ),
    consultar(
      `${VENDIDO}
       select local::date::text as fecha, sum(total) as ventas, coalesce(sum(costo), 0) as costo
       from vendido
       group by 1`,
      [ahora],
    ),
    consultar(
      // En un pago mixto, lo devuelto baja las dos partes en proporción: así los
      // medios siempre suman las ventas del mes.
      `select p.medio, sum(p.monto) as total
       from ventas v
       cross join lateral (
         select round((v.total - v.devuelto) * v.monto_tarjeta / nullif(v.total, 0)) as tarjeta
       ) t
       cross join lateral (values
         (case v.medio_pago when 'mixto' then 'efectivo' else v.medio_pago end,
          v.total - v.devuelto - coalesce(t.tarjeta, 0)),
         ('tarjeta', coalesce(t.tarjeta, 0))
       ) p (medio, monto)
       where v.estado = 'completada' and v.fecha >= $1
       group by 1`,
      [inicioMes],
    ),
    // El descuento es de la venta completa: se reparte entre sus productos.
    consultar(
      `select p.nombre, p.unidad, sum(d.cantidad - d.cantidad_devuelta) as cantidad,
              sum((d.total - d.total_devuelto) * coalesce(v.total / nullif(v.subtotal, 0), 1)) as ventas,
              sum((d.cantidad - d.cantidad_devuelta) * d.precio_compra_unitario) as costo
       from detalle_ventas d
       join ventas v on v.id = d.venta_id
       join productos p on p.id = d.producto_id
       where v.estado = 'completada' and v.fecha >= $1 and d.cantidad > d.cantidad_devuelta
       group by p.id
       order by sum((d.total - d.total_devuelto) * coalesce(v.total / nullif(v.subtotal, 0), 1)) / $2
                - sum((d.cantidad - d.cantidad_devuelta) * d.precio_compra_unitario) desc, p.nombre
       limit 5`,
      [inicioMes, 1 + IVA],
    ),
    consultar(
      `select coalesce(sum((d.total - d.total_devuelto) * coalesce(v.total / nullif(v.subtotal, 0), 1)), 0) as total
       from detalle_ventas d
       join ventas v on v.id = d.venta_id
       where v.estado = 'completada' and v.fecha >= $1 and d.precio_compra_unitario = 0`,
      [inicioMes],
    ),
    consultar(
      `select coalesce(sum(saldo_pendiente), 0) as total,
              count(distinct cliente_id) as clientes,
              coalesce(sum(saldo_pendiente) filter (where fecha < $1), 0) as atrasado
       from fiados
       where estado = 'pendiente'`,
      [inicioDiaChile(sumarDias(hoy, -30))],
    ),
    consultar(
      `select coalesce(sum(greatest(stock, 0) * precio_compra), 0) as valor,
              count(*) filter (where precio_compra = 0) as sin_costo,
              count(*) filter (where stock <= stock_minimo) as bajo_stock,
              count(*) filter (where id in (select producto_id from productos_por_contar())) as por_contar
       from productos
       where activo`,
    ),
    consultar(
      `select nombre, unidad, stock, stock_minimo
       from productos
       where activo and stock <= stock_minimo
       order by stock / nullif(stock_minimo, 0) nulls last, nombre
       limit 5`,
    ),
  ]);

  const periodo = (nombre: string, anterior: string) => {
    const buscar = (n: string) => periodos.find((p) => p.nombre === n)!;
    const fila = buscar(nombre);
    const ventas = Number(fila.ventas);
    return {
      ventas,
      ganancia: ganancia(fila),
      cantidad: Number(fila.cantidad),
      variacion: variacion(ventas, Number(buscar(anterior).ventas)),
    };
  };

  const dias = new Map(porDia.map((d) => [d.fecha, d]));
  const totalMedio = new Map(medios.map((m) => [m.medio, Number(m.total)]));

  return {
    hoy: periodo('hoy', 'hoyAntes'),
    mes: periodo('mes', 'mesAntes'),
    dias: Array.from({ length: DIAS }, (_, i) => {
      const fecha = sumarDias(hoy, i - DIAS + 1);
      const fila = dias.get(fecha);
      return { fecha, ventas: Number(fila?.ventas ?? 0), ganancia: fila ? ganancia(fila) : 0 };
    }),
    mediosPago: {
      efectivo: totalMedio.get('efectivo') ?? 0,
      tarjeta: totalMedio.get('tarjeta') ?? 0,
      transferencia: totalMedio.get('transferencia') ?? 0,
      fiado: totalMedio.get('fiado') ?? 0,
    },
    productos: productos.map((p) => ({
      nombre: p.nombre,
      unidad: p.unidad,
      cantidad: Number(p.cantidad),
      ventas: Math.round(Number(p.ventas)),
      ganancia: ganancia(p),
    })),
    ventasSinCosto: Math.round(Number(sinCosto.total)),
    fiados: {
      total: Number(fiados.total),
      clientes: Number(fiados.clientes),
      atrasado: Number(fiados.atrasado),
    },
    inventario: {
      valor: Math.round(Number(inventario.valor)),
      sinCosto: Number(inventario.sin_costo),
      bajoStock: Number(inventario.bajo_stock),
      porContar: Number(inventario.por_contar),
      porReponer: porReponer.map((p) => ({
        nombre: p.nombre,
        unidad: p.unidad,
        stock: Number(p.stock),
        minimo: Number(p.stock_minimo),
      })),
    },
  };
}
