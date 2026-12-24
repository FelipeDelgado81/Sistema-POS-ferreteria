import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Caja from '@/pages/caja/Caja';
import type { CajaActual } from '@/types';

const sesion = vi.hoisted(() => ({ esAdmin: true }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => sesion }));
vi.mock('@/services/impresoraService', () => ({ getImpresora: vi.fn(), abrirCajon: vi.fn() }));
vi.mock('@/services/cajaService', () => ({
  getCajaActual: vi.fn(),
  getCajaPendiente: vi.fn(),
  getCierresCaja: vi.fn(),
  getCajaDetalle: vi.fn(),
  cerrarCaja: vi.fn(),
}));
import {
  cerrarCaja, getCajaActual, getCajaDetalle, getCajaPendiente, getCierresCaja,
} from '@/services/cajaService';
import { abrirCajon, getImpresora } from '@/services/impresoraService';

const olvidada: CajaActual = {
  id: 'caja-vieja', fecha: '2026-05-20', estado: 'abierta', fondoInicial: 1000,
  ventasEfectivo: 500, ventasTarjeta: 0, ventasTransferencia: 0, ventasFiado: 0, abonosTarjeta: 0, abonosTransferencia: 0, ingresos: 0, retiros: 0,
  efectivoEsperado: 1500, efectivoFisico: null, diferencia: null,
  abiertaAt: '2026-05-20T13:00:00Z', cerradaAt: null, cerradaPor: null,
  lineas: [{ hora: '2026-05-20T15:00:00Z', tipo: 'venta_efectivo', descripcion: 'Venta #abc', monto: 500, usuario: 'Ana' }],
};

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Caja />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.resetAllMocks();
  sesion.esAdmin = true;
  vi.mocked(getCajaActual).mockResolvedValue(null);
  vi.mocked(getCajaPendiente).mockResolvedValue(null);
  vi.mocked(getCierresCaja).mockResolvedValue([]);
});

it('pide cerrar la caja olvidada antes de abrir la de hoy', async () => {
  vi.mocked(getCajaPendiente).mockResolvedValue(olvidada);
  vi.mocked(cerrarCaja).mockResolvedValue({ ...olvidada, estado: 'cerrada', diferencia: -100 });
  abrir();
  expect(await screen.findByText('La caja del 20-05-2026 quedó abierta')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Abrir Caja' })).toBeDisabled();

  await userEvent.click(screen.getByRole('button', { name: 'Cerrar la caja del 20-05-2026' }));
  expect(screen.getByText('$1.500')).toBeInTheDocument();
  await userEvent.type(screen.getByPlaceholderText('0'), '1400');
  vi.mocked(getCajaPendiente).mockResolvedValue(null);
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar Cierre' }));

  expect(cerrarCaja).toHaveBeenCalledWith({ cajaId: 'caja-vieja', efectivoFisico: 1400 });
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Abrir Caja' })).toBeEnabled());
  // La de ayer no pasa a ser la de hoy.
  expect(screen.getByText('La caja de hoy no está abierta')).toBeInTheDocument();
});

it('el administrador revisa un cierre anterior', async () => {
  vi.mocked(getCierresCaja).mockResolvedValue([
    { id: 'c1', fecha: '2026-05-20', ventasEfectivo: 500, ventasTarjeta: 0, ventasTransferencia: 0, efectivoEsperado: 1500, efectivoFisico: 1400, diferencia: -100 },
  ]);
  vi.mocked(getCajaDetalle).mockResolvedValue({ ...olvidada, estado: 'cerrada', cerradaPor: 'Beto' });
  abrir();
  const fila = (await screen.findByText('20-05-2026')).closest('tr')!;
  expect(within(fila).getByText('Faltante de $100')).toBeInTheDocument();
  await userEvent.click(within(fila).getByRole('button', { name: /Ver el cierre/ }));
  expect(await screen.findByText(/Venta #abc · Ana/)).toBeInTheDocument();
  expect(screen.getByText('La cerró Beto')).toBeInTheDocument();
  expect(getCajaDetalle).toHaveBeenCalledWith('c1');
});

it('un vendedor no ve los cierres anteriores', async () => {
  sesion.esAdmin = false;
  abrir();
  await screen.findByText('La caja de hoy no está abierta');
  expect(screen.queryByText('Cierres anteriores')).not.toBeInTheDocument();
  expect(getCierresCaja).not.toHaveBeenCalled();
});

it('muestra los abonos junto a lo vendido con tarjeta y transferencia, con el total para el banco', async () => {
  vi.mocked(getCajaActual).mockResolvedValue({
    ...olvidada, ventasTransferencia: 1000, abonosTransferencia: 700,
    lineas: [{ hora: '2026-05-20T15:00:00Z', tipo: 'abono_transferencia', descripcion: 'Abono fiado - Eva', monto: 700, usuario: 'Ana' }],
  });
  abrir();
  expect(await screen.findByText('+ $700 en abonos = $1.700')).toBeInTheDocument();
  expect(screen.getByText('Abono Transferencia')).toBeInTheDocument();
});

describe('cajón', () => {
  const conImpresora = (nombre: string | null, cajon = true) =>
    vi.mocked(getImpresora).mockResolvedValue({
      nombre, cajon, ancho: 48, alVender: true, sinTildes: false, encabezado: 'Ferretería Inventada', pie: '',
    });

  it('se abre con un botón, y si falla dice por qué', async () => {
    conImpresora('Ticket');
    vi.mocked(abrirCajon).mockRejectedValue(new Error('La impresora está apagada'));
    abrir();
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir cajón' }));
    expect(await screen.findByText('La impresora está apagada')).toBeInTheDocument();
  });

  it.each([[null, true], ['Ticket', false]])('con impresora %s y cajón %s no ofrece el botón', async (nombre, cajon) => {
    conImpresora(nombre, cajon);
    abrir();
    await waitFor(() => expect(getImpresora).toHaveBeenCalled());
    await screen.findByText('La caja de hoy no está abierta');
    expect(screen.queryByRole('button', { name: 'Abrir cajón' })).not.toBeInTheDocument();
  });
});
