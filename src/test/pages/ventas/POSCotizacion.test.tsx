import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, NavLink, Route, Routes } from 'react-router-dom';
import POS from '@/pages/ventas/POS';
import Cotizaciones from '@/pages/cotizaciones/Cotizaciones';
import { mockProductos } from '@/mock/productos';
import { getProductos } from '@/services/productosService';
import { createVenta } from '@/services/ventasService';
import { imprimirVenta } from '@/services/impresoraService';
import { crearCotizacion, getCotizacion, getCotizaciones } from '@/services/cotizacionesService';
import { getSesion } from '@/services/sesionService';
import { cotizacion } from '../cotizaciones/cotizacionPrueba';

vi.mock('@/services/productosService', () => ({ getProductos: vi.fn() }));
vi.mock('@/services/ventasService', () => ({ createVenta: vi.fn() }));
vi.mock('@/services/impresoraService', () => ({ imprimirVenta: vi.fn(async () => {}) }));
vi.mock('@/services/clientesService', () => ({ getClientes: vi.fn(), createCliente: vi.fn() }));
vi.mock('@/services/sesionService', () => ({ getSesion: vi.fn() }));
vi.mock('@/services/cotizacionesService', () => ({ crearCotizacion: vi.fn(), getCotizacion: vi.fn(), getCotizaciones: vi.fn() }));
vi.mock('@/pages/cotizaciones/cotizacionPdf', () => ({ descargarCotizacion: vi.fn(), imprimirCotizacion: vi.fn() }));

const base = { ...mockProductos[0], stock: 10, active: true };
const martillo = { ...base, id: 'p1', code: '1', name: 'Martillo', priceRetail: 1200, priceWholesale: 900 };
const cable = { ...base, id: 'p2', code: '2', name: 'Cable', priceRetail: 500, priceWholesale: 400, unidad: 'metro' as const };

const abrir = (ruta: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[ruta]}>
        <NavLink to="/ventas">Ir a vender</NavLink>
        <NavLink to="/cotizaciones">Ir a cotizaciones</NavLink>
        <Routes>
          <Route path="/ventas" element={<POS />} />
          <Route path="/cotizaciones" element={<Cotizaciones />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const pulsar = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }));
const agregarMartillo = () => pulsar(/^Martillo/);
const pasarAVenta = async (cambios = {}, boton: string | RegExp = 'Pasar a venta') => {
  vi.mocked(getCotizacion).mockResolvedValue({ ...cotizacion, ...cambios });
  await pulsar('Ver cotización N° 12');
  await pulsar(boton);
  // El título de la ventana también dice «Cotización N° 12»: se espera la pantalla de venta.
  await screen.findByText('Carrito de Venta');
};
const cobrar = async () => {
  await pulsar(/Tarjeta \(F9\)/);
  await waitFor(() => expect(createVenta).toHaveBeenCalled());
  return vi.mocked(createVenta).mock.calls[0][0];
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getProductos).mockResolvedValue([martillo, cable]);
  vi.mocked(createVenta).mockResolvedValue({ id: 'v1' });
  vi.mocked(imprimirVenta).mockResolvedValue();
  vi.mocked(getSesion).mockResolvedValue({ id: 'u1', usuario: 'ana', nombre: 'Ana', rol: 'seller' });
  vi.mocked(getCotizaciones).mockResolvedValue([cotizacion]);
  vi.mocked(crearCotizacion).mockResolvedValue(cotizacion);
});

it('el carrito se conserva al cambiar de pantalla', async () => {
  abrir('/ventas');
  await agregarMartillo();
  await userEvent.click(screen.getByText('Ir a cotizaciones'));
  await userEvent.click(screen.getByText('Ir a vender'));
  expect(await screen.findByLabelText('Cantidad de Martillo')).toHaveValue('1');
});

describe('cotizar el carrito', () => {
  it('guarda el carrito como cotización y lo deja vacío, sin vender', async () => {
    abrir('/ventas');
    await screen.findByRole('button', { name: /^Martillo/ });
    expect(screen.getByRole('button', { name: 'Cotización' })).toBeDisabled();
    await agregarMartillo();
    await pulsar('Cotización');
    await pulsar('Guardar cotización');
    expect(await screen.findByText('Cotización N° 12 guardada')).toBeInTheDocument();
    expect(vi.mocked(crearCotizacion).mock.calls[0][0]).toMatchObject({
      items: [{ productoId: 'p1', cantidad: 1 }], tipoPrecio: 'minorista', totalEsperado: 1200,
    });
    await pulsar('Listo');
    expect(screen.getByText('El carrito está vacío')).toBeInTheDocument();
    expect(createVenta).not.toHaveBeenCalled();
  });

  it('se puede cotizar lo que no alcanza en el stock, aunque no se pueda cobrar', async () => {
    vi.mocked(getProductos).mockResolvedValue([{ ...martillo, stock: 0 }]);
    abrir('/ventas');
    await agregarMartillo();
    expect(screen.getByRole('button', { name: /Tarjeta \(F9\)/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cotización' })).toBeEnabled();
  });
});

describe('pasar una cotización a venta', () => {
  it('carga el carrito, muestra el precio que cambió y cobra el cotizado', async () => {
    abrir('/cotizaciones');
    await pasarAVenta();
    expect(screen.getByLabelText('Cantidad de Martillo')).toHaveValue('2');
    expect(screen.getByLabelText('Cantidad de Cable')).toHaveValue('2,5');
    expect(screen.getByText('Precio cotizado. Hoy vale $1.200')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cotización' })).toBeDisabled();

    expect(await cobrar()).toMatchObject({
      cotizacionId: 'q1', clienteId: 'c1', tipoPrecio: 'minorista', totalEsperado: 3000, descuentoTipo: 'fixed', descuentoValor: 250,
      items: [{ productoId: 'p1', cantidad: 2 }, { productoId: 'p2', cantidad: 2.5 }],
    });
    expect(await screen.findByText('El carrito está vacío')).toBeInTheDocument();
    expect(screen.queryByText(/Cotización N° 12/)).not.toBeInTheDocument();
  });

  it('lo que se agrega se cobra al precio de hoy y sin el descuento de la cotización', async () => {
    abrir('/cotizaciones');
    await pasarAVenta({ descuentoTipo: 'percent', descuentoValor: 20 });
    const martillos = screen.getByLabelText('Cantidad de Martillo');
    await userEvent.clear(martillos);
    await userEvent.type(martillos, '6');
    expect(screen.getByText('2 a $1.000 cotizado y 4 a $1.200')).toBeInTheDocument();
    expect(screen.getByText('Descuento 20% de lo cotizado')).toBeInTheDocument();
    // 2 × 1.000 + 4 × 1.200 + 2,5 × 500 = 8.050, menos el 20% de 3.250.
    expect(await cobrar()).toMatchObject({ totalEsperado: 7400, descuentoTipo: 'percent', descuentoValor: 20 });
  });

  it('si un administrador cambia el descuento, es sobre toda la venta', async () => {
    vi.mocked(getSesion).mockResolvedValue({ id: 'u1', usuario: 'ana', nombre: 'Ana', rol: 'admin' });
    abrir('/cotizaciones');
    await pasarAVenta({ descuentoTipo: 'percent', descuentoValor: 20 });
    const martillos = screen.getByLabelText('Cantidad de Martillo');
    await userEvent.clear(martillos);
    await userEvent.type(martillos, '6');
    await pulsar('Descuento');
    expect(screen.getByText('$7.400', { selector: 'span.text-xl' })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Descuento'));
    await userEvent.type(screen.getByLabelText('Descuento'), '10');
    await pulsar('Aplicar');
    expect(await cobrar()).toMatchObject({ totalEsperado: 7245, descuentoValor: 10 });
  });

  it('vencida, cobra los precios de hoy y muestra cuánto se había cotizado', async () => {
    abrir('/cotizaciones');
    await pasarAVenta({ estado: 'vencida' });
    expect(screen.getByText('Se cotizó a $1.000')).toBeInTheDocument();
    expect(screen.getByText(/Venció el 08-01-2027/)).toBeInTheDocument();
    expect(await cobrar()).toMatchObject({ cotizacionId: 'q1', totalEsperado: 3650, descuentoTipo: 'none', descuentoValor: 0 });
  });

  it('se puede quitar la cotización y seguir con los precios de hoy, sin su descuento', async () => {
    abrir('/cotizaciones');
    await pasarAVenta();
    await pulsar('Usar precios de hoy');
    expect(screen.queryByText(/Cotización N° 12/)).not.toBeInTheDocument();
    const venta = await cobrar();
    expect(venta).toMatchObject({ totalEsperado: 3650, descuentoTipo: 'none' });
    expect(venta.cotizacionId).toBeUndefined();
  });

  it('al vaciar el carrito, la venta que sigue no queda con la cotización', async () => {
    abrir('/cotizaciones');
    await pasarAVenta();
    await userEvent.click(screen.getByLabelText('Quitar Martillo'));
    await userEvent.click(screen.getByLabelText('Quitar Cable'));
    await agregarMartillo();
    const venta = await cobrar();
    expect(venta).toMatchObject({ totalEsperado: 1200, descuentoTipo: 'none' });
    expect(venta.cotizacionId).toBeUndefined();
  });

  it('avisa lo que ya no se vende', async () => {
    vi.mocked(getProductos).mockResolvedValue([{ ...martillo, active: false }, cable]);
    abrir('/cotizaciones');
    await pasarAVenta();
    expect(screen.getByText(/Ya no se vende: Martillo/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Cantidad de Martillo')).not.toBeInTheDocument();
  });

  it('si había una venta a medias, avisa antes de reemplazarla', async () => {
    abrir('/ventas');
    await agregarMartillo();
    await userEvent.click(screen.getByText('Ir a cotizaciones'));
    vi.mocked(getCotizacion).mockResolvedValue(cotizacion);
    await pulsar('Ver cotización N° 12');
    expect(await screen.findByText(/El carrito tiene 1 producto/)).toBeInTheDocument();
    await pulsar('Reemplazar el carrito');
    expect(await screen.findByLabelText('Cantidad de Martillo')).toHaveValue('2');
  });
});
