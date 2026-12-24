import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CotizacionDoc } from '@/pages/cotizaciones/cotizacionPdf';
import { cotizacion } from './cotizacionPrueba';

// react-pdf dibuja en un PDF: aquí se reemplaza por HTML para leer el texto.
vi.mock('@react-pdf/renderer', () => {
  const Caja = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return { Document: Caja, Page: Caja, View: Caja, Text: Caja, StyleSheet: { create: (s: object) => s }, pdf: vi.fn() };
});

it('dice que no es una boleta, hasta cuándo vale y cuánto suma', () => {
  render(<CotizacionDoc cotizacion={cotizacion} />);
  expect(screen.getByText('Cotización N° 12')).toBeInTheDocument();
  expect(screen.getByText(/No es una boleta ni una factura/)).toBeInTheDocument();
  expect(screen.getByText(/08-01-2027/)).toBeInTheDocument();
  expect(screen.getByText(/Eva Pérez/)).toBeInTheDocument();
  expect(screen.getByText('2,5 m')).toBeInTheDocument();
  expect(screen.getByText('-$250')).toBeInTheDocument();
  expect(screen.getByText('$3.000')).toBeInTheDocument();
});

it('muestra los precios cotizados, no los de hoy', () => {
  render(<CotizacionDoc cotizacion={{ ...cotizacion, clienteNombre: null, clienteRut: null, descuentoMonto: 0 }} />);
  expect(screen.getByText('$1.000')).toBeInTheDocument();
  expect(screen.queryByText('$1.200')).not.toBeInTheDocument();
  expect(screen.queryByText('Descuento')).not.toBeInTheDocument();
  expect(screen.queryByText(/Cliente/)).not.toBeInTheDocument();
});
