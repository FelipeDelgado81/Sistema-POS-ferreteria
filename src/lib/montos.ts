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

// En efectivo no hay monedas de $1 ni $5: de 1 a 5 pesos baja a la decena, de 6 a 9
// sube. Igual que `redondear_efectivo` en la base. El `+ 0` evita el «-0».
export const redondearEfectivo = (monto: number) => Math.ceil((monto - 5) / 10) * 10 + 0;

export const clp = (n: number) => `$${n.toLocaleString('es-CL')}`;

// Pesos enteros, con o sin punto de miles. Si no se entiende, 0.
export const leerPesos = (texto: string) =>
  /^(\d+|\d{1,3}(\.\d{3})+)$/.test(texto.trim()) ? Number(texto.replaceAll('.', '')) : 0;

// Igual que en server/lib/iva.ts: el precio de venta incluye IVA y el costo no.
const IVA = 0.19;

export const sinIva = (monto: number) => Math.round(monto / (1 + IVA));
