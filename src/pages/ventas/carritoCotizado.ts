import { redondearCantidad } from '@/lib/cantidades';
import { totalLinea } from '@/lib/montos';
import type { CartItem, Cotizacion, Descuento, Producto } from '@/types';

export type PriceType = 'retail' | 'wholesale';

// La cotización de la que viene el carrito, con lo que se cotizó de cada producto.
export interface CotizacionEnCarrito
  extends Pick<Cotizacion, 'id' | 'numero' | 'estado' | 'vence' | 'clienteId' | 'clienteNombre'> {
  priceType: PriceType;
  cotizados: Record<string, { precio: number; cantidad: number }>;
  descuento: Descuento;
  // Productos cotizados que ya no se venden.
  faltan: string[];
}

export function carritoDeCotizacion(c: Cotizacion, productos: Producto[]) {
  const items: CartItem[] = [];
  const cotizados: CotizacionEnCarrito['cotizados'] = {};
  const faltan: string[] = [];
  for (const { productoId, nombre, cantidad, precioUnitario } of c.items) {
    const producto = productos.find((p) => p.id === productoId && p.active);
    if (producto) {
      items.push({ ...producto, quantity: cantidad });
      cotizados[producto.id] = { precio: precioUnitario, cantidad };
    } else {
      faltan.push(nombre);
    }
  }
  const priceType: PriceType = c.tipoPrecio === 'mayorista' ? 'wholesale' : 'retail';
  // El descuento era por comprar antes de la fecha.
  const descuento: Descuento =
    c.estado === 'vigente' ? { tipo: c.descuentoTipo, valor: c.descuentoValor } : { tipo: 'none', valor: 0 };
  const { id, numero, estado, vence, clienteId, clienteNombre } = c;
  const cotizacion: CotizacionEnCarrito = {
    id, numero, estado, vence, clienteId, clienteNombre, priceType, cotizados, descuento, faltan,
  };

  return { items, priceType, descuento, cotizacion };
}

export const precioDeHoy = (p: Producto, priceType: PriceType) => (priceType === 'retail' ? p.priceRetail : p.priceWholesale);

export interface LineaEnVenta {
  cantidad: number;
  precio: number;
  cotizada: boolean;
}

const vale = (cotizacion: CotizacionEnCarrito | null, priceType: PriceType) =>
  cotizacion?.estado === 'vigente' && cotizacion.priceType === priceType;

// Igual que `procesar_venta` en la base: el precio cotizado vale hasta que vence, con el mismo
// tipo de precio y hasta la cantidad cotizada. Lo demás va al precio de hoy.
export function lineasEnVenta(
  p: Producto,
  cantidad: number,
  priceType: PriceType,
  cotizacion: CotizacionEnCarrito | null,
): LineaEnVenta[] {
  const cotizado = vale(cotizacion, priceType) ? cotizacion!.cotizados[p.id] : undefined;
  const deHoy = { precio: precioDeHoy(p, priceType), cotizada: false };
  if (!cotizado) return [{ cantidad, ...deHoy }];

  const lineas = [{ cantidad: Math.min(cantidad, cotizado.cantidad), precio: cotizado.precio, cotizada: true }];
  if (cantidad > cotizado.cantidad) lineas.push({ cantidad: redondearCantidad(cantidad - cotizado.cantidad), ...deHoy });
  return lineas;
}

export const totalDeLineas = (lineas: LineaEnVenta[]) => lineas.reduce((suma, l) => suma + totalLinea(l.cantidad, l.precio), 0);

// Sobre cuánto se calcula un descuento: el de la cotización, solo sobre lo cotizado.
export function baseDescuento(
  lineas: LineaEnVenta[],
  { tipo, valor }: Descuento,
  priceType: PriceType,
  cotizacion: CotizacionEnCarrito | null,
): number {
  const esDeLaCotizacion =
    vale(cotizacion, priceType) && cotizacion!.descuento.tipo === tipo && cotizacion!.descuento.valor === valor;
  return totalDeLineas(esDeLaCotizacion ? lineas.filter((l) => l.cotizada) : lineas);
}
