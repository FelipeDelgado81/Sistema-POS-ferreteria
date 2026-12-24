import { expect, it } from 'vitest';
import { montoDescuento, redondearEfectivo, sinIva, totalLinea } from '@/lib/montos';

// Los mismos redondeos que hace la base: si difieren, la venta se rechaza.
it.each([
  [1.5, 990, 1485],
  [1.15, 990, 1139],
  [0.333, 1990, 663],
  [1.005, 1100, 1106],
  [3, 990.5, 2972],
])('%s × $%s = $%s', (cantidad, precio, total) => {
  expect(totalLinea(cantidad, precio)).toBe(total);
});

it.each([
  ['none', 0, 0],
  ['percent', 10, 100],
  ['percent', 12.55, 125],
  ['percent', 100, 999],
  ['fixed', 300, 300],
  ['fixed', 5000, 999],
] as const)('descuento %s de %s sobre $999 = $%s', (tipo, valor, monto) => {
  expect(montoDescuento(999, tipo, valor)).toBe(monto);
});

it.each([[0, 0], [3, 0], [660, 660], [661, 660], [665, 660], [666, 670]])('$%s en efectivo se paga con $%s', (monto, pagado) => {
  expect(redondearEfectivo(monto)).toBe(pagado);
});

it('separa el IVA de un precio que ya lo incluye', () => {
  expect(sinIva(11900)).toBe(10000);
  expect(sinIva(1990)).toBe(1672);
  expect(sinIva(0)).toBe(0);
});
