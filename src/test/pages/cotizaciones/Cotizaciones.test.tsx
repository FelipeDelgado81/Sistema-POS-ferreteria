import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import Cotizaciones from '@/pages/cotizaciones/Cotizaciones';
import { getCotizacion, getCotizaciones } from '@/services/cotizacionesService';
import { cotizacion } from './cotizacionPrueba';

vi.mock('@/services/cotizacionesService', () => ({ getCotizacion: vi.fn(), getCotizaciones: vi.fn(), crearCotizacion: vi.fn() }));
vi.mock('@/pages/cotizaciones/cotizacionPdf', () => ({ descargarCotizacion: vi.fn(), imprimirCotizacion: vi.fn() }));

const abrir = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><Cotizaciones /></MemoryRouter>
    </QueryClientProvider>,
  );
};
const verDetalle = async (cambios = {}) => {
  vi.mocked(getCotizacion).mockResolvedValue({ ...cotizacion, ...cambios });
  await abrir();
  await userEvent.click(await screen.findByRole('button', { name: 'Ver cotización N° 12' }));
  await screen.findByText('Martillo');
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCotizaciones).mockResolvedValue([cotizacion]);
});

it('muestra la lista y busca por número o cliente y por estado', async () => {
  await abrir();
  const fila = await screen.findByRole('row', { name: /Eva Pérez/ });
  for (const texto of ['12', '08-01-2027', 'Vigente', '$3.000']) expect(within(fila).getByText(texto)).toBeInTheDocument();

  await userEvent.type(screen.getByLabelText('Buscar'), 'eva');
  await userEvent.selectOptions(screen.getByLabelText('Estado'), 'Vencida');
  await waitFor(() => expect(getCotizaciones).toHaveBeenLastCalledWith({ buscar: 'eva', estado: 'vencida' }));
});

it('sin resultados lo dice', async () => {
  vi.mocked(getCotizaciones).mockResolvedValue([]);
  await abrir();
  expect(await screen.findByText(/Todavía no hay cotizaciones/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Buscar'), 'x');
  expect(await screen.findByText('No hay cotizaciones con esa búsqueda.')).toBeInTheDocument();
});

it('mientras vale, avisa qué precio cambió y que se respeta el cotizado', async () => {
  await verDetalle();
  expect(screen.getByText('Hoy vale $1.200')).toBeInTheDocument();
  expect(screen.getAllByText(/Hoy vale/)).toHaveLength(1);
  expect(screen.getByText(/se cobran los precios cotizados/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Imprimir' })).toBeInTheDocument();
});

it('vencida, avisa que se cobran los precios de hoy y sin el descuento', async () => {
  await verDetalle({ estado: 'vencida' });
  expect(screen.getByText(/se cobran los precios de hoy, sin el descuento/)).toBeInTheDocument();
});

it('avisa qué producto ya no se vende', async () => {
  await verDetalle({ items: [{ ...cotizacion.items[0], precioHoy: null }] });
  expect(screen.getByText('Ya no se vende')).toBeInTheDocument();
});

it('una vendida no se vuelve a vender', async () => {
  await verDetalle({ estado: 'vendida', ventaId: 'v1' });
  expect(screen.queryByRole('button', { name: 'Pasar a venta' })).not.toBeInTheDocument();
  expect(screen.getByText(/Ya se vendió/)).toBeInTheDocument();
});
