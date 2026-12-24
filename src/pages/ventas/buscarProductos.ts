import type { Producto } from '@/types';

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

export function buscarPorCodigo(productos: Producto[], texto: string): Producto | undefined {
  return productos.find((p) => p.code === texto.trim());
}

// Cada palabra debe aparecer en el nombre o en el código, en cualquier orden.
export function filtrarProductos(productos: Producto[], texto: string): Producto[] {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return productos;
  return productos.filter((p) => {
    const contenido = normalizar(`${p.name} ${p.code}`);
    return palabras.every((palabra) => contenido.includes(palabra));
  });
}
