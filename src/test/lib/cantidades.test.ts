import { describe, expect, it } from 'vitest';
import { cantidadValida, formatearCantidad, leerDecimal } from '@/lib/cantidades';

describe('leerDecimal', () => {
  it.each([
    ['1,5', 1.5],
    ['1.5', 1.5],
    [' 2 ', 2],
    ['0,125', 0.125],
    ['', 0],
    ['1,2,3', 0],
    ['1e3', 0],
    ['-2', 0],
    ['abc', 0],
  ])('lee %j como %s', (texto, valor) => {
    expect(leerDecimal(texto)).toBe(valor);
  });
});

it.each([
  [1.5, 'metro', '1,5 m'],
  [0.125, 'kilo', '0,125 kg'],
  [2.5, 'litro', '2,5 L'],
  [12, 'unidad', '12 und'],
] as const)('muestra %s de %s como %s', (cantidad, unidad, texto) => {
  expect(formatearCantidad(cantidad, unidad)).toBe(texto);
});

it.each([
  [1.5, 'metro', true],
  [1.5, 'unidad', false],
  [2, 'unidad', true],
  [0, 'metro', false],
  [1.2345, 'kilo', false],
  [11, 'metro', false],
] as const)('con stock 10, vender %s de %s: %s', (quantity, unidad, valida) => {
  expect(cantidadValida(quantity, { unidad, stock: 10 })).toBe(valida);
});
