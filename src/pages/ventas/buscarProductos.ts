import { filtrarPorTexto } from '@/lib/busqueda';
import type { Producto } from '@/types';

export function buscarPorCodigo(productos: Producto[], texto: string): Producto | undefined {
  return productos.find((p) => p.code === texto.trim());
}

export function filtrarProductos(productos: Producto[], texto: string): Producto[] {
  return filtrarPorTexto(productos, texto, (p) => `${p.name} ${p.code}`);
}
