import type { Cotizacion } from '@/types';

export const cotizacion: Cotizacion = {
  id: 'q1', numero: 12, fecha: '2026-12-24T15:00:00Z', vence: '2027-01-08', estado: 'vigente',
  clienteId: 'c1', clienteNombre: 'Eva Pérez', clienteRut: '1-9', vendedorNombre: 'Ana', ventaId: null,
  tipoPrecio: 'minorista', subtotal: 3250, descuentoTipo: 'fixed', descuentoValor: 250, descuentoMonto: 250, total: 3000,
  items: [
    { productoId: 'p1', nombre: 'Martillo', unidad: 'unidad', cantidad: 2, precioUnitario: 1000, precioHoy: 1200, total: 2000 },
    { productoId: 'p2', nombre: 'Cable', unidad: 'metro', cantidad: 2.5, precioUnitario: 500, precioHoy: 500, total: 1250 },
  ],
};
