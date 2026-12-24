import type { DescuentoTipo } from '@/types';

// Estos cálculos repiten los de `procesar_venta` en la base, que rechaza la venta
// si el total no coincide. Se multiplica con enteros porque 1.005 * 1100 da
// 1105.4999… en JavaScript y redondearía para el otro lado.

export const totalLinea = (cantidad: number, precio: number) =>
  Math.round((Math.round(cantidad * 1000) * Math.round(precio * 100)) / 100_000);

export function montoDescuento(subtotal: number, tipo: DescuentoTipo, valor: number): number {
  if (tipo === 'percent') return Math.round((subtotal * Math.round(Math.min(valor, 100) * 100)) / 10_000);
  if (tipo === 'fixed') return Math.min(Math.round(valor), subtotal);
  return 0;
}
