import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FiadoDetalleModal from '@/pages/clientes/components/FiadoDetalleModal';
import { getFiadosCliente, registrarAbono } from '@/services/fiadosService';
import type { Cliente, Fiado } from '@/types';

vi.mock('@/services/fiadosService', () => ({ getFiadosCliente: vi.fn(), registrarAbono: vi.fn() }));

const cliente: Cliente = {
  id: 'c1', razonSocial: 'Eva', rut: '', direccion: '', email: '', telefono: '',
  tipo: 'Persona', deuda: 1000, createdAt: '2026-12-01T12:00:00Z',
};
const fiado: Fiado = {
  id: 'f1', ventaId: 'v1', clienteId: 'c1', montoOriginal: 1500, devuelto: 0, saldoPendiente: 1000, estado: 'pendiente',
  fecha: '2026-12-01T12:00:00Z',
  abonos: [{ id: 'a1', monto: 500, fecha: '2026-12-02T12:00:00Z', notas: null, medioPago: 'tarjeta' }],
};

it('el abono guarda con qué se pagó', async () => {
  vi.mocked(getFiadosCliente).mockResolvedValue([fiado]);
  vi.mocked(registrarAbono).mockResolvedValue(fiado);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FiadoDetalleModal cliente={cliente} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/· Tarjeta/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Registrar abono' }));
  await userEvent.type(screen.getByPlaceholderText(/Monto/), '400');
  await userEvent.selectOptions(screen.getByLabelText('Pagado con'), 'Transferencia');
  await userEvent.click(screen.getByRole('button', { name: 'Registrar abono' }));
  await waitFor(() =>
    expect(registrarAbono).toHaveBeenCalledWith('f1', { monto: 400, notas: undefined, medioPago: 'transferencia' }),
  );
});

it('en efectivo el saldo se paga redondeado; con transferencia, exacto', async () => {
  vi.mocked(getFiadosCliente).mockResolvedValue([{ ...fiado, saldoPendiente: 668 }]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FiadoDetalleModal cliente={cliente} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Registrar abono' }));
  expect(screen.getByText('En efectivo, toda la deuda se paga con $670.')).toBeInTheDocument();
  await userEvent.type(screen.getByPlaceholderText(/Monto/), '670');
  expect(screen.getByRole('button', { name: 'Registrar abono' })).toBeEnabled();
  await userEvent.selectOptions(screen.getByLabelText('Pagado con'), 'Transferencia');
  expect(screen.getByRole('button', { name: 'Registrar abono' })).toBeDisabled();
});

it('muestra lo que bajó la deuda por devolver productos', async () => {
  vi.mocked(getFiadosCliente).mockResolvedValue([{ ...fiado, devuelto: 300, saldoPendiente: 700 }]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FiadoDetalleModal cliente={cliente} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Productos devueltos')).toBeInTheDocument();
  expect(screen.getByText('$300')).toBeInTheDocument();
});
