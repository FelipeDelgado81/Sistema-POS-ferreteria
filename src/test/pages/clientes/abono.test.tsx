import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FiadoDetalleModal from '@/pages/clientes/components/FiadoDetalleModal';
import { corregirAbono, getFiadosCliente, registrarAbono, registrarAbonoCliente } from '@/services/fiadosService';
import type { Cliente, Fiado } from '@/types';

const sesion = vi.hoisted(() => ({ esAdmin: true }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => sesion }));
vi.mock('@/services/fiadosService', () => ({
  getFiadosCliente: vi.fn(), registrarAbono: vi.fn(), registrarAbonoCliente: vi.fn(), corregirAbono: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  sesion.esAdmin = true;
});

const cliente: Cliente = {
  id: 'c1', razonSocial: 'Eva', rut: '', direccion: '', email: '', telefono: '',
  tipo: 'Persona', deuda: 1000, createdAt: '2026-12-01T12:00:00Z',
};
const fiado: Fiado = {
  id: 'f1', ventaId: 'v1', clienteId: 'c1', montoOriginal: 1500, devuelto: 0, saldoPendiente: 1000, estado: 'pendiente',
  fecha: '2026-12-01T12:00:00Z',
  abonos: [{ id: 'a1', monto: 500, fecha: '2026-12-02T12:00:00Z', notas: null, medioPago: 'tarjeta', pagoId: 'p1', usuario: 'Ana', anulado: null }],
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

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FiadoDetalleModal cliente={cliente} onClose={vi.fn()} />
    </QueryClientProvider>,
  );

it('con varias deudas se pueden pagar juntas', async () => {
  vi.mocked(getFiadosCliente).mockResolvedValue([fiado, { ...fiado, id: 'f2', saldoPendiente: 400, abonos: [] }]);
  vi.mocked(registrarAbonoCliente).mockResolvedValue({ pagoId: 'p2' });
  abrir();
  await userEvent.click(await screen.findByRole('button', { name: 'Abonar a toda la deuda' }));
  await userEvent.type(screen.getByPlaceholderText('Monto (máx $1.400)'), '1400');
  await userEvent.selectOptions(screen.getByLabelText('Pagado con'), 'Tarjeta');
  await userEvent.click(screen.getAllByRole('button', { name: 'Registrar abono' })[0]);
  await waitFor(() =>
    expect(registrarAbonoCliente).toHaveBeenCalledWith('c1', { monto: 1400, notas: undefined, medioPago: 'tarjeta' }),
  );
});

it('con una sola deuda no ofrece pagar varias', async () => {
  vi.mocked(getFiadosCliente).mockResolvedValue([fiado]);
  abrir();
  await screen.findByRole('button', { name: 'Registrar abono' });
  expect(screen.queryByRole('button', { name: 'Abonar a toda la deuda' })).not.toBeInTheDocument();
});

it('un administrador corrige el pago completo, aunque haya cubierto dos deudas', async () => {
  const [abono] = fiado.abonos;
  vi.mocked(getFiadosCliente).mockResolvedValue([
    fiado, { ...fiado, id: 'f2', saldoPendiente: 0, estado: 'pagado', abonos: [{ ...abono, id: 'a2', monto: 300 }] },
  ]);
  vi.mocked(corregirAbono).mockResolvedValue({ pagoId: 'p9' });
  abrir();
  expect(await screen.findAllByText(/parte de un pago de \$800/)).toHaveLength(2);
  await userEvent.click(screen.getAllByRole('button', { name: /^Corregir/ })[0]);
  const monto = screen.getByPlaceholderText(/Monto/);
  expect(monto).toHaveValue(800);
  expect(screen.getByLabelText('Pagado con')).toHaveValue('tarjeta');
  await userEvent.clear(monto);
  await userEvent.type(monto, '80');
  await userEvent.type(screen.getByPlaceholderText('Motivo (opcional)'), 'Un cero de más');
  await userEvent.click(screen.getByRole('button', { name: 'Guardar corrección' }));
  await waitFor(() =>
    expect(corregirAbono).toHaveBeenCalledWith('p1', { monto: 80, medioPago: 'tarjeta', motivo: 'Un cero de más' }),
  );
});

it('anular un abono pide confirmar', async () => {
  vi.mocked(getFiadosCliente).mockResolvedValue([fiado]);
  vi.mocked(corregirAbono).mockResolvedValue({ pagoId: null });
  abrir();
  await userEvent.click(await screen.findByRole('button', { name: /^Corregir/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Anular el abono' }));
  expect(corregirAbono).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Sí, anular' }));
  await waitFor(() => expect(corregirAbono).toHaveBeenCalledWith('p1', { monto: 0, medioPago: 'tarjeta', motivo: undefined }));
});

it('un vendedor no corrige, y un abono anulado se ve tachado con su motivo', async () => {
  sesion.esAdmin = false;
  vi.mocked(getFiadosCliente).mockResolvedValue([
    { ...fiado, abonos: [{ ...fiado.abonos[0], anulado: { por: 'Jefa', motivo: 'Repetido' } }] },
  ]);
  abrir();
  expect(await screen.findByText(/Anulado por Jefa: Repetido/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Corregir/ })).not.toBeInTheDocument();
});
