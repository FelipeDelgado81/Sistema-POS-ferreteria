import type { CartItem, Producto, Unidad } from '@/types';

export const UNIDADES: Record<Unidad, { nombre: string; abreviatura: string }> = {
  unidad: { nombre: 'Unidad', abreviatura: 'und' },
  metro: { nombre: 'Metro', abreviatura: 'm' },
  kilo: { nombre: 'Kilo', abreviatura: 'kg' },
  litro: { nombre: 'Litro', abreviatura: 'L' },
};

// Paso de los campos numéricos: lo que se mide o se pesa acepta 3 decimales.
export const pasoCantidad = (unidad: Unidad = 'unidad') => (unidad === 'unidad' ? 1 : 0.001);

export const redondearCantidad = (valor: number) => Math.round(valor * 1000) / 1000;

export const numeroCantidad = (cantidad: number) =>
  cantidad.toLocaleString('es-CL', { maximumFractionDigits: 3 });

export const formatearCantidad = (cantidad: number, unidad: Unidad) =>
  `${numeroCantidad(cantidad)} ${UNIDADES[unidad].abreviatura}`;

// Lee lo que escribe el vendedor, con coma o con punto. Si no es un número, 0.
export function leerDecimal(texto: string): number {
  const limpio = texto.trim().replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(limpio) ? Number(limpio) : 0;
}

export function cantidadValida(cantidad: number, { unidad, stock }: Pick<Producto, 'unidad' | 'stock'>): boolean {
  if (cantidad <= 0 || cantidad > stock || redondearCantidad(cantidad) !== cantidad) return false;
  return unidad !== 'unidad' || Number.isInteger(cantidad);
}

// La cantidad está bien escrita, alcance o no el stock.
export const cantidadEscrita = ({ quantity, unidad }: Pick<CartItem, 'quantity' | 'unidad'>) =>
  cantidadValida(quantity, { unidad, stock: Infinity });
