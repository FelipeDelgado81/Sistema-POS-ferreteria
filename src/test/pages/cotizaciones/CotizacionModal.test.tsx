import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CotizacionModal from '@/pages/ventas/components/CotizacionModal';
import { crearCotizacion } from '@/services/cotizacionesService';
import { getClientes } from '@/services/clientesService';
import { descargarCotizacion, imprimirCotizacion } from '@/pages/cotizaciones/cotizacionPdf';
import { cotizacion } from './cotizacionPrueba';

vi.mock('@/services/cotizacionesService', () => ({ crearCotizacion: vi.fn() }));
vi.mock('@/services/clientesService', () => ({ getClientes: vi.fn(), createCliente: vi.fn() }));
vi.mock('@/pages/cotizaciones/cotizacionPdf', () => ({ descargarCotizacion: vi.fn(), imprimirCotizacion: vi.fn() }));

const carrito = {
  items: [{ productoId: 'p1', cantidad: 2 }],
  tipoPrecio: 'minorista' as const,
  totalEsperado: 2000,
  descuentoTipo: 'none' as const,
  descuentoValor: 0,
};
const onGuardada = vi.fn();
const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CotizacionModal carrito={carrito} onClose={vi.fn()} onGuardada={onGuardada} />
    </QueryClientProvider>,
  );
const dentroDe = (dias: number) => {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() + dias);
  return fecha.toLocaleDateString('en-CA');
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(crearCotizacion).mockResolvedValue(cotizacion);
  vi.mocked(getClientes).mockResolvedValue([
    { id: 'c1', razonSocial: 'Eva Pérez', rut: '', direccion: '', email: '', telefono: '', tipo: 'Persona', deuda: 0, createdAt: '' },
  ]);
});

it('sin tocar nada guarda sin cliente y por 15 días, y después deja imprimir o guardar el PDF', async () => {
  abrir();
  await userEvent.click(screen.getByRole('button', { name: 'Guardar cotización' }));
  await waitFor(() => expect(crearCotizacion).toHaveBeenCalled());
  expect(vi.mocked(crearCotizacion).mock.calls[0][0]).toEqual({ ...carrito, clienteId: undefined, vence: dentroDe(15) });

  expect(await screen.findByText('Cotización N° 12 guardada')).toBeInTheDocument();
  expect(onGuardada).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
  await waitFor(() => expect(imprimirCotizacion).toHaveBeenCalledWith(cotizacion));
  await userEvent.click(screen.getByRole('button', { name: 'Guardar PDF' }));
  await waitFor(() => expect(descargarCotizacion).toHaveBeenCalledWith(cotizacion));
});

it('no deja elegir más de 90 días', () => {
  abrir();
  expect(screen.getByLabelText('Los precios valen hasta')).toHaveAttribute('max', dentroDe(90));
});

it('se puede elegir al cliente y otra fecha', async () => {
  abrir();
  await userEvent.click(screen.getByRole('button', { name: 'Elegir cliente' }));
  await userEvent.click(await screen.findByRole('button', { name: /Eva Pérez/ }));
  await userEvent.clear(screen.getByLabelText('Los precios valen hasta'));
  await userEvent.type(screen.getByLabelText('Los precios valen hasta'), dentroDe(3));
  await userEvent.click(screen.getByRole('button', { name: 'Guardar cotización' }));
  await waitFor(() => expect(crearCotizacion).toHaveBeenCalled());
  expect(vi.mocked(crearCotizacion).mock.calls[0][0]).toMatchObject({ clienteId: 'c1', vence: dentroDe(3) });
});

it('si no se pudo guardar, dice por qué y no vacía el carrito', async () => {
  vi.mocked(crearCotizacion).mockRejectedValue(new Error('Los precios cambiaron'));
  abrir();
  await userEvent.click(screen.getByRole('button', { name: 'Guardar cotización' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Los precios cambiaron');
  expect(onGuardada).not.toHaveBeenCalled();
});

it('si el PDF falla, lo dice', async () => {
  vi.mocked(imprimirCotizacion).mockRejectedValue(new Error('x'));
  abrir();
  await userEvent.click(screen.getByRole('button', { name: 'Guardar cotización' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Imprimir' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo crear el documento');
});
