// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { aEscPos, ABRIR_CAJON } from '../../../server/lib/impresora/escpos';
import { crearTicket, type VentaTicket } from '../../../server/lib/impresora/ticket';

const venta = (cambios: Partial<VentaTicket> = {}): VentaTicket => ({
  id: 'abcd1234-0000-0000-0000-000000000000',
  fecha: new Date('2026-12-24T11:03:00Z'),
  estado: 'completada',
  vendedorNombre: 'Ana',
  clienteNombre: null,
  medioPago: 'efectivo',
  subtotal: 18740,
  descuentoMonto: 0,
  total: 18740,
  devuelto: 0,
  redondeo: 0,
  pagoEfectivo: 18740,
  pagoTarjeta: 0,
  montoRecibido: 20000,
  vuelto: 1260,
  items: [
    { productoNombre: 'Martillo carpintero 16 oz', unidad: 'unidad', cantidad: 1, precioUnitario: 8990, total: 8990 },
    { productoNombre: 'Cable eléctrico 2,5 mm', unidad: 'metro', cantidad: 12.5, precioUnitario: 780, total: 9750 },
  ],
  ...cambios,
});
const config = { ancho: 48, encabezado: 'Ferretería Inventada\nCalle Falsa 123', pie: 'Gracias por su compra' };
const textos = (v = venta(), c = config, copia = false) => crearTicket(v, c, { copia }).map((l) => l.texto);
// Las columnas se separan con espacios: para comparar basta con uno.
const junto = (...args: Parameters<typeof textos>) => textos(...args).map((t) => t.trim().replace(/ +/g, ' '));

describe('ticket', () => {
  it('muestra la venta y dice que no es boleta', () => {
    expect(junto()).toEqual([
      'Ferretería Inventada',
      'Calle Falsa 123',
      '='.repeat(48),
      'COMPROBANTE DE VENTA',
      'NO ES BOLETA',
      '='.repeat(48),
      'Fecha: 24-12-2026 Hora: 08:03',
      'Venta: abcd1234 Atendió: Ana',
      '-'.repeat(48),
      'Martillo carpintero 16 oz',
      '1 un × $8.990 $8.990',
      'Cable eléctrico 2,5 mm',
      '12,5 m × $780 $9.750',
      '-'.repeat(48),
      'TOTAL $18.740',
      'Efectivo $18.740',
      'Recibido $20.000',
      'Vuelto $1.260',
      '-'.repeat(48),
      'Gracias por su compra',
    ]);
  });

  it.each([48, 32])('nada se sale del papel de %i letras', (ancho) => {
    const larga = venta({
      total: 123456789,
      vendedorNombre: 'María Fernanda de los Ángeles González',
      clienteNombre: 'Constructora e Inmobiliaria Cordillera Limitada',
      items: [
        { productoNombre: 'Tornillo autoperforante cabeza hexagonal con golilla 12 x 3 pulgadas', unidad: 'unidad', cantidad: 123456, precioUnitario: 1234567, total: 152414703552 },
        { productoNombre: 'x'.repeat(100), unidad: 'metro', cantidad: 1234.567, precioUnitario: 100, total: 123457 },
      ],
    });
    const lineas = crearTicket(larga, { ...config, ancho, encabezado: 'Ferretería y Barraca Inventada SpA' });
    for (const { texto, grande } of lineas) expect(texto.length).toBeLessThanOrEqual(grande ? ancho / 2 : ancho);
    expect(lineas.map((l) => l.texto).join('')).toContain('$123.456.789');
  });

  it('el efectivo redondeado, el descuento y el pago mixto se explican', () => {
    const lineas = junto(venta({
      subtotal: 1700, descuentoMonto: 38, total: 1662, medioPago: 'mixto', redondeo: -2,
      pagoTarjeta: 1000, pagoEfectivo: 660, montoRecibido: null, vuelto: null,
    }));
    const desde = lineas.indexOf('Subtotal $1.700');
    expect(lineas.slice(desde, desde + 6)).toEqual([
      'Subtotal $1.700', 'Descuento -$38', 'TOTAL $1.662', 'Redondeo del efectivo -$2', 'Tarjeta $1.000', 'Efectivo $660',
    ]);
  });

  it('un fiado lleva el nombre del cliente y nada pagado', () => {
    const lineas = junto(venta({ medioPago: 'fiado', clienteNombre: 'Eva', pagoEfectivo: 0, montoRecibido: null }));
    expect(lineas).toContain('Cliente: Eva');
    expect(lineas).toContain('Fiado: queda por pagar $18.740');
    expect(lineas.join()).not.toContain('Efectivo');
  });

  it('una copia lo dice, y también si la venta se anuló o tuvo devoluciones', () => {
    expect(junto()).not.toContain('COPIA');
    expect(junto(venta(), config, true)).toContain('COPIA');
    expect(junto(venta({ estado: 'anulada' }), config, true)).toContain('VENTA ANULADA');
    expect(junto(venta({ devuelto: 5000 }), config, true)).toContain('Devuelto después -$5.000');
  });
});

describe('órdenes para la impresora', () => {
  const datos = (texto: string, sinTildes = false) => aEscPos([{ texto }], { sinTildes });

  it('escribe tildes en la tabla de letras 850, y al final corta el papel', () => {
    const bytes = datos('Ñandú 12 × ½');
    expect(bytes.subarray(0, 7)).toEqual(Buffer.from([0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 2]));
    expect(bytes.includes(Buffer.from([0xa5, ...Buffer.from('and'), 0xa3, 0x20, 0x31, 0x32, 0x20, 0x9e, 0x20, 0xab, 0x0a]))).toBe(true);
    expect(bytes.subarray(-4)).toEqual(Buffer.from([0x1d, 0x56, 66, 0]));
  });

  it('puede escribir sin tildes', () => {
    expect(datos('Ñandú 12 × ½', true).includes('Nandu 12 x 1/2\n')).toBe(true);
  });

  it('cambia por algo legible lo que la impresora no conoce', () => {
    expect(datos('“Tubo” 2″ – 5€ 漢').includes('"Tubo" 2" - 5? ?\n')).toBe(true);
  });

  it('un nombre de producto no puede dar órdenes a la impresora', () => {
    const bytes = datos('a\x1bp\x00b');
    expect(bytes.includes('a p b\n')).toBe(true);
  });

  it('centra, agranda y destaca, y vuelve a lo normal', () => {
    const bytes = aEscPos([{ texto: 'A', grande: true, negrita: true, centro: true }, { texto: 'B' }], {});
    const [a, b] = [bytes.indexOf('A\n'), bytes.indexOf('B\n')];
    expect(bytes.subarray(a - 9, a)).toEqual(Buffer.from([0x1b, 0x61, 1, 0x1b, 0x45, 1, 0x1d, 0x21, 0x11]));
    expect(bytes.subarray(b - 9, b)).toEqual(Buffer.from([0x1b, 0x61, 0, 0x1b, 0x45, 0, 0x1d, 0x21, 0]));
  });

  it('el cajón se abre sin imprimir ni cortar, en cualquiera de los dos cables', () => {
    expect(ABRIR_CAJON).toEqual(Buffer.from([0x1b, 0x70, 0, 25, 250, 0x1b, 0x70, 1, 25, 250]));
  });
});
