import type { CartItem, Cotizacion, Descuento, Producto } from '@/types';

export type PriceType = 'retail' | 'wholesale';

// La cotización de la que viene el carrito, con sus precios por producto.
export interface CotizacionEnCarrito
  extends Pick<Cotizacion, 'id' | 'numero' | 'estado' | 'vence' | 'clienteId' | 'clienteNombre'> {
  priceType: PriceType;
  precios: Record<string, number>;
  // Productos cotizados que ya no se venden.
  faltan: string[];
}

export function carritoDeCotizacion(c: Cotizacion, productos: Producto[]) {
  const items: CartItem[] = [];
  const precios: Record<string, number> = {};
  const faltan: string[] = [];
  for (const { productoId, nombre, cantidad, precioUnitario } of c.items) {
    const producto = productos.find((p) => p.id === productoId && p.active);
    if (producto) {
      items.push({ ...producto, quantity: cantidad });
      precios[producto.id] = precioUnitario;
    } else {
      faltan.push(nombre);
    }
  }
  const priceType: PriceType = c.tipoPrecio === 'mayorista' ? 'wholesale' : 'retail';
  // El descuento era por comprar antes de la fecha.
  const descuento: Descuento =
    c.estado === 'vigente' ? { tipo: c.descuentoTipo, valor: c.descuentoValor } : { tipo: 'none', valor: 0 };
  const { id, numero, estado, vence, clienteId, clienteNombre } = c;
  const cotizacion: CotizacionEnCarrito = { id, numero, estado, vence, clienteId, clienteNombre, priceType, precios, faltan };

  return { items, priceType, descuento, cotizacion };
}

export const precioDeHoy = (p: Producto, priceType: PriceType) => (priceType === 'retail' ? p.priceRetail : p.priceWholesale);

// Igual que `procesar_venta` en la base: el cotizado vale hasta que vence y con el mismo tipo de precio.
export function precioEnVenta(p: Producto, priceType: PriceType, cotizacion: CotizacionEnCarrito | null): number {
  const cotizado = cotizacion?.estado === 'vigente' && cotizacion.priceType === priceType && cotizacion.precios[p.id];
  return cotizado || precioDeHoy(p, priceType);
}
