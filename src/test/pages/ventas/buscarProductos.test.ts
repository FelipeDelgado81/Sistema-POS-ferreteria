import { describe, expect, it } from 'vitest';
import { buscarPorCodigo, filtrarProductos } from '@/pages/ventas/buscarProductos';
import { mockProductos } from '@/mock/productos';

const crear = (id: string, code: string, name: string) => ({ ...mockProductos[0], id, code, name });
const productos = [
  crear('1', '555', 'Clavo 7801 galvanizado'),
  crear('2', '7801', 'Taladro eléctrico'),
  crear('3', '78012', 'Martillo de goma'),
];
const ids = (lista: { id: string }[]) => lista.map((p) => p.id);

describe('buscarPorCodigo', () => {
  it('encuentra solo el código exacto, aunque otro nombre lo contenga', () => {
    expect(buscarPorCodigo(productos, ' 7801 ')?.id).toBe('2');
    expect(buscarPorCodigo(productos, '780')).toBeUndefined();
  });
});

describe('filtrarProductos', () => {
  it('sin texto devuelve todos', () => {
    expect(filtrarProductos(productos, '  ')).toHaveLength(3);
  });

  it('busca por nombre sin importar tildes ni mayúsculas', () => {
    expect(ids(filtrarProductos(productos, 'ELECTRICO'))).toEqual(['2']);
  });

  it('acepta las palabras en cualquier orden', () => {
    expect(ids(filtrarProductos(productos, 'goma martillo'))).toEqual(['3']);
  });

  it('busca también por parte del código', () => {
    expect(ids(filtrarProductos(productos, '7801'))).toEqual(['1', '2', '3']);
  });
});
