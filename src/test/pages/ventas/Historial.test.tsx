import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Historial from '@/pages/ventas/Historial';
import type { VentaDetalle, VentaListItem } from '@/types';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ esAdmin: true }) }));
vi.mock('@/services/ventasService', () => ({ getVentas: vi.fn(), getVenta: vi.fn(), anularVenta: vi.fn() }));
import { anularVenta, getVentas } from '@/services/ventasService';

const deAyer = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
const venta = (cambios: Partial<VentaListItem> = {}): VentaListItem => ({
  id: 'v1', fecha: deAyer(), clienteNombre: null, subtotal: 5000, descuentoMonto: 0, total: 5000,
  medioPago: 'efectivo', pagoEfectivo: 5000, estado: 'completada', numeroDte: null, vendedorNombre: 'Ana', ...cambios,
});

async function pedirAnular(cambios: Partial<VentaListItem> = {}) {
  vi.mocked(getVentas).mockResolvedValue([venta(cambios)]);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Historial />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByTitle('Anular venta'));
}
const casilla = () => screen.queryByRole('checkbox', { name: /Devolví \$5\.000 en efectivo/ });
const confirmar = () => userEvent.click(screen.getByRole('button', { name: 'Anular' }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(anularVenta).mockResolvedValue({} as VentaDetalle);
});

it('al anular una venta en efectivo de otro día, descuenta la devolución', async () => {
  await pedirAnular();
  expect(casilla()).toBeChecked();
  await confirmar();
  expect(anularVenta).toHaveBeenCalledWith('v1', { devolverEfectivo: true });
});

it('se puede anular sin haber devuelto plata', async () => {
  await pedirAnular();
  await userEvent.click(casilla()!);
  await confirmar();
  expect(anularVenta).toHaveBeenCalledWith('v1', { devolverEfectivo: false });
});

it.each([{ fecha: new Date().toISOString() }, { medioPago: 'tarjeta' as const, pagoEfectivo: 0 }])('con %o no pregunta', async (cambios) => {
  await pedirAnular(cambios);
  expect(casilla()).not.toBeInTheDocument();
});
