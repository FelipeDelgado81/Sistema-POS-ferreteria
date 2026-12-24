import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Clientes from '@/pages/clientes/Clientes';
import { resumirDeudas } from '@/pages/clientes/resumirDeudas';
import { descargarDeudasPDF } from '@/pages/clientes/deudasPdf';
import { getClientes } from '@/services/clientesService';
import { getFiadosPendientes } from '@/services/fiadosService';
import type { Cliente, Fiado } from '@/types';

vi.mock('@/services/clientesService', () => ({ getClientes: vi.fn(), createCliente: vi.fn() }));
vi.mock('@/services/fiadosService', () => ({ getFiadosPendientes: vi.fn() }));
vi.mock('@/pages/clientes/deudasPdf', () => ({ descargarDeudasPDF: vi.fn() }));

const cliente = (id: string, razonSocial: string, deuda: number): Cliente => ({
  id, razonSocial, deuda, telefono: `9-${id}`, rut: '', direccion: '', email: '', tipo: 'Persona', createdAt: '',
});
const fiado = (clienteId: string, saldoPendiente: number, fecha: string): Fiado => ({
  id: `${clienteId}-${fecha}`, clienteId, saldoPendiente, fecha, ventaId: null, montoOriginal: null, devuelto: 0,
  estado: 'pendiente', abonos: [],
});
const clientes = [cliente('a', 'Ana', 500), cliente('b', 'Beto', 0), cliente('c', 'Caro', 900)];
const fiados = [
  fiado('a', 500, '2026-12-01T12:00:00Z'),
  fiado('c', 600, '2026-12-20T12:00:00Z'),
  fiado('c', 300, '2026-10-05T12:00:00Z'),
];
const deudas = [
  { cliente: 'Caro', telefono: '9-c', compras: 2, desde: '2026-10-05T12:00:00Z', total: 900 },
  { cliente: 'Ana', telefono: '9-a', compras: 1, desde: '2026-12-01T12:00:00Z', total: 500 },
];

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Clientes />
    </QueryClientProvider>,
  );
const boton = () => screen.getByRole('button', { name: /Reporte de deudas/ });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getClientes).mockResolvedValue(clientes);
  vi.mocked(getFiadosPendientes).mockResolvedValue(fiados);
});

it('suma lo que debe cada cliente, desde la deuda más antigua', () => {
  expect(resumirDeudas(clientes, fiados)).toEqual(deudas);
});

describe('botón del reporte', () => {
  it('descarga el listado', async () => {
    abrir();
    await waitFor(() => expect(boton()).toBeEnabled());
    await userEvent.click(boton());
    await waitFor(() => expect(descargarDeudasPDF).toHaveBeenCalledWith(deudas));
  });

  it('si nadie debe, no hay nada que descargar', async () => {
    vi.mocked(getClientes).mockResolvedValue([clientes[1]]);
    abrir();
    await screen.findByText('Beto');
    expect(boton()).toBeDisabled();
  });

  it('si falla, lo dice', async () => {
    vi.mocked(getFiadosPendientes).mockRejectedValue(new Error('Sin conexión'));
    abrir();
    await waitFor(() => expect(boton()).toBeEnabled());
    await userEvent.click(boton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión');
  });
});
