import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Historial from '@/pages/ventas/Historial';
import type { VentaDetalle, VentaListItem } from '@/types';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ esAdmin: true }) }));
vi.mock('@/services/impresoraService', () => ({ getImpresora: vi.fn(), imprimirVenta: vi.fn() }));
vi.mock('@/services/ventasService', () => ({ getVentas: vi.fn(), getVenta: vi.fn(), anularVenta: vi.fn(),
  calcularDevolucion: vi.fn(), devolverProductos: vi.fn(),
}));
import { anularVenta, calcularDevolucion, devolverProductos, getVenta, getVentas } from '@/services/ventasService';
import { getImpresora, imprimirVenta } from '@/services/impresoraService';

const deAyer = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
const venta = (cambios: Partial<VentaListItem> = {}): VentaListItem => ({
  id: 'v1', fecha: deAyer(), clienteNombre: null, subtotal: 5000, descuentoMonto: 0, total: 5000, devuelto: 0,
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

describe('devolver productos', () => {
  const detalle = (cambios: Partial<VentaDetalle> = {}): VentaDetalle => ({
    ...venta(), clienteRut: null, descuentoTipo: 'none', descuentoValor: 0, pagoTarjeta: 0, redondeo: 0,
    montoRecibido: null, vuelto: null, mediosDevolucion: ['efectivo'], devoluciones: [],
    items: [
      { id: 'd1', productoId: 'p1', productoNombre: 'Martillo', codigo: '1', unidad: 'unidad', cantidad: 3, cantidadDevuelta: 1, precioUnitario: 1000, total: 3000 },
      { id: 'd2', productoId: 'p2', productoNombre: 'Cable', codigo: '2', unidad: 'metro', cantidad: 2, cantidadDevuelta: 0, precioUnitario: 1000, total: 2000 },
    ],
    ...cambios,
  });
  const abrirDetalle = async (cambios: Partial<VentaDetalle> = {}) => {
    vi.mocked(getVentas).mockResolvedValue([venta(cambios)]);
    vi.mocked(getVenta).mockResolvedValue(detalle(cambios));
    vi.mocked(calcularDevolucion).mockResolvedValue({ monto: 1000, efectivo: 1000, otro: 0, deuda: 0 });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Historial />
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByTitle('Ver detalle'));
    await screen.findByText('Martillo');
  };
  const abrir = async (cambios: Partial<VentaDetalle> = {}) => {
    await abrirDetalle(cambios);
    await userEvent.click(screen.getByRole('button', { name: 'Devolver productos' }));
  };
  const cantidad = (nombre: string) => screen.getByLabelText(`Cantidad de ${nombre} a devolver`);
  const boton = () => screen.getByRole('button', { name: 'Confirmar devolución' });

  describe('copia del ticket', () => {
    const conImpresora = (nombre: string | null) =>
      vi.mocked(getImpresora).mockResolvedValue({
        nombre, ancho: 48, alVender: true, cajon: true, sinTildes: false, encabezado: 'Ferretería Inventada', pie: '',
      });

    it('la imprime, y si falla dice por qué', async () => {
      conImpresora('Ticket');
      vi.mocked(imprimirVenta).mockRejectedValue(new Error('La impresora no tiene papel'));
      await abrirDetalle();
      await userEvent.click(await screen.findByRole('button', { name: 'Imprimir copia del ticket' }));
      expect(imprimirVenta).toHaveBeenCalledWith('v1', { copia: true });
      expect(await screen.findByText('La impresora no tiene papel')).toBeInTheDocument();
    });

    it('sin impresora elegida no la ofrece', async () => {
      conImpresora(null);
      await abrirDetalle();
      await waitFor(() => expect(getImpresora).toHaveBeenCalled());
      expect(screen.queryByRole('button', { name: 'Imprimir copia del ticket' })).not.toBeInTheDocument();
    });
  });

  it('muestra cuánto entregar antes de confirmar y envía solo lo elegido', async () => {
    vi.mocked(devolverProductos).mockResolvedValue(detalle());
    await abrir();
    expect(boton()).toBeDisabled();
    await userEvent.type(cantidad('Martillo'), '1');
    await userEvent.type(screen.getByLabelText('Motivo (opcional)'), 'Fallado');
    expect(await screen.findByText('Entrega $1.000 en efectivo')).toBeInTheDocument();
    expect(calcularDevolucion).toHaveBeenLastCalledWith('v1', { items: [{ detalleId: 'd1', cantidad: 1 }], medio: 'efectivo' });
    await userEvent.click(boton());
    await waitFor(() =>
      expect(devolverProductos).toHaveBeenCalledWith('v1', {
        items: [{ detalleId: 'd1', cantidad: 1 }], medio: 'efectivo', motivo: 'Fallado',
        esperado: { monto: 1000, efectivo: 1000, otro: 0, deuda: 0 },
      }),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirmar devolución' })).not.toBeInTheDocument());
  });

  it.each([['Martillo', '3'], ['Martillo', '0,5'], ['Cable', '2,1'], ['Cable', 'x']])(
    'de %s no deja devolver %s', async (nombre, texto) => {
      await abrir();
      await userEvent.type(cantidad(nombre), texto);
      expect(cantidad(nombre)).toBeInvalid();
      expect(boton()).toBeDisabled();
    },
  );

  it('si se pagó con tarjeta, propone devolver a la tarjeta y deja elegir efectivo', async () => {
    await abrir({ medioPago: 'tarjeta', pagoEfectivo: 0, pagoTarjeta: 5000, mediosDevolucion: ['efectivo', 'tarjeta'] });
    vi.mocked(calcularDevolucion).mockResolvedValue({ monto: 1000, efectivo: 0, otro: 1000, deuda: 0 });
    await userEvent.type(cantidad('Cable'), '1');
    expect(await screen.findByText('Devuelve $1.000 a la tarjeta, en la máquina de pago')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Devolver con'), 'Efectivo');
    await waitFor(() => expect(vi.mocked(calcularDevolucion).mock.lastCall![1].medio).toBe('efectivo'));
  });

  it('si algo falla, dice por qué y no se cierra', async () => {
    vi.mocked(devolverProductos).mockRejectedValue(new Error('la caja de hoy tiene que estar abierta'));
    await abrir();
    await userEvent.type(cantidad('Martillo'), '1');
    await waitFor(() => expect(boton()).toBeEnabled());
    await userEvent.click(boton());
    expect(await screen.findByRole('alert')).toHaveTextContent('la caja de hoy tiene que estar abierta');
    // Los montos pudieron cambiar: se vuelven a pedir.
    await waitFor(() => expect(calcularDevolucion).toHaveBeenCalledTimes(2));
    expect(boton()).toBeInTheDocument();
  });

  it('una venta con devoluciones muestra qué se devolvió y ya no se puede anular', async () => {
    await abrirDetalle({
      devuelto: 1000,
      devoluciones: [{
        id: 'x', fecha: deAyer(), motivo: 'Fallado', usuario: 'Ana', monto: 1000, efectivo: 1000, otro: 0, medioOtro: null, deuda: 0,
        items: [{ productoNombre: 'Martillo', unidad: 'unidad', cantidad: 1 }],
      }],
    });
    expect(screen.getByText(/1 und de Martillo/)).toBeInTheDocument();
    expect(screen.getAllByText('Con devolución').length).toBeGreaterThan(0);
    expect(screen.getByText('Total del período').nextSibling).toHaveTextContent('$4.000');
    expect(screen.queryByTitle('Anular venta')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anular Venta' })).not.toBeInTheDocument();
  });
});
