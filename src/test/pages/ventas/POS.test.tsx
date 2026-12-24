import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, type AxiosResponse } from 'axios';
import POS from '@/pages/ventas/POS';
import { mockProductos } from '@/mock/productos';

vi.mock('@/services/productosService', () => ({
  getProductos: vi.fn(),
  createProducto: vi.fn(),
  updateProducto: vi.fn(),
  deleteProducto: vi.fn(),
  bulkImportProductos: vi.fn(),
}));
vi.mock('@/services/ventasService', () => ({ createVenta: vi.fn() }));
vi.mock('@/services/clientesService', () => ({ getClientes: vi.fn(), createCliente: vi.fn() }));
vi.mock('@/services/sesionService', () => ({ getSesion: vi.fn() }));

import { getProductos } from '@/services/productosService';
import { createVenta } from '@/services/ventasService';
import type { Cliente } from '@/types';
import { createCliente, getClientes } from '@/services/clientesService';
import { getSesion } from '@/services/sesionService';

const martillo = {
  ...mockProductos[0],
  id: 'p1',
  code: '111',
  name: 'Martillo',
  priceRetail: 1000,
  priceWholesale: 900,
  stock: 10,
  active: true,
};

async function abrir() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <POS />
    </QueryClientProvider>,
  );
  await screen.findAllByRole('button', { name: /Martillo/ });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getProductos).mockResolvedValue([martillo]);
  vi.mocked(createVenta).mockResolvedValue({ id: 'v1' });
  vi.mocked(getSesion).mockResolvedValue({ id: 'u1', usuario: 'ana', nombre: 'Ana', rol: 'seller' });
});

describe('POS', () => {
  it('envía el tipo de precio y el total mostrado, no el precio', async () => {
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: 'Mayorista' }));
    await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    await userEvent.click(screen.getByRole('button', { name: /Tarjeta/ }));

    await waitFor(() => expect(createVenta).toHaveBeenCalled());
    expect(vi.mocked(createVenta).mock.calls[0][0]).toMatchObject({
      items: [{ productoId: 'p1', cantidad: 1 }],
      tipoPrecio: 'mayorista',
      totalEsperado: 900,
    });
    expect(vi.mocked(createVenta).mock.calls[0][0].items[0]).not.toHaveProperty('precioUnitario');
  });

  it('si los precios cambiaron, avisa y actualiza el carrito', async () => {
    const respuesta = { status: 400, data: { error: 'Los precios cambiaron' } } as AxiosResponse;
    vi.mocked(createVenta).mockRejectedValue(
      new AxiosError('x', undefined, undefined, undefined, respuesta),
    );
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    vi.mocked(getProductos).mockResolvedValue([{ ...martillo, priceRetail: 1200 }]);
    await userEvent.click(screen.getByRole('button', { name: /Tarjeta/ }));

    expect(await screen.findByText('Los precios cambiaron')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('$1.200').length).toBeGreaterThan(1));
    expect(screen.queryByText('$1.000')).not.toBeInTheDocument();
  });

  it('la transferencia se cobra solo después de confirmar que llegó', async () => {
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
    expect(createVenta).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Ya llegó, confirmar venta' }));
    await waitFor(() => expect(createVenta).toHaveBeenCalled());
    expect(vi.mocked(createVenta).mock.calls[0][0]).toMatchObject({ medioPago: 'transferencia', totalEsperado: 1000 });
    expect(await screen.findByText('Venta por $1.000 completada (Transferencia).')).toBeInTheDocument();
  });

  describe('cantidades', () => {
    const cantidad = () => screen.getByLabelText('Cantidad de Martillo');
    const escribir = async (texto: string) => {
      await userEvent.clear(cantidad());
      await userEvent.type(cantidad(), texto);
    };
    const tarjeta = () => screen.getByRole('button', { name: /Tarjeta/ });

    it('por metro acepta decimales con coma y cobra el total redondeado', async () => {
      vi.mocked(getProductos).mockResolvedValue([{ ...martillo, unidad: 'metro', priceRetail: 990 }]);
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await escribir('1,15');
      await userEvent.click(tarjeta());
      await waitFor(() => expect(createVenta).toHaveBeenCalled());
      expect(vi.mocked(createVenta).mock.calls[0][0]).toMatchObject({
        items: [{ productoId: 'p1', cantidad: 1.15 }],
        totalEsperado: 1139,
      });
    });

    it.each(['0', '1,5', '11', 'x'])('con la cantidad %s de un producto por unidad no deja cobrar', async (texto) => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await escribir(texto);
      expect(cantidad()).toHaveValue(texto);
      expect(cantidad()).toBeInvalid();
      expect(tarjeta()).toBeDisabled();
      await escribir('3');
      expect(tarjeta()).toBeEnabled();
    });

    it('los botones suman y restan de a uno sin pasarse del stock', async () => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await escribir('9');
      await userEvent.click(screen.getByRole('button', { name: '+' }));
      await userEvent.click(screen.getByRole('button', { name: '+' }));
      expect(cantidad()).toHaveValue('10');
      await userEvent.click(screen.getByRole('button', { name: '-' }));
      expect(cantidad()).toHaveValue('9');
    });
  });

  describe('fiado', () => {
    const cliente = (id: string, razonSocial: string, deuda = 0): Cliente => ({
      id, razonSocial, deuda, rut: '', direccion: '', email: '', telefono: '', tipo: 'Persona', createdAt: '',
    });
    const abrirFiado = async () => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Fiado' }));
    };

    it('elige al cliente, muestra cómo queda su deuda y vende a su nombre', async () => {
      vi.mocked(getClientes).mockResolvedValue([cliente('c1', 'Eva Pérez', 5000), cliente('c2', 'Juan')]);
      await abrirFiado();
      await userEvent.type(await screen.findByLabelText('Buscar cliente'), 'perez');
      expect(screen.queryByRole('button', { name: /Juan/ })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /Eva Pérez/ }));
      expect(screen.getByText('$6.000')).toBeInTheDocument();
      expect(createVenta).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole('button', { name: 'Confirmar fiado' }));
      await waitFor(() => expect(createVenta).toHaveBeenCalled());
      expect(vi.mocked(createVenta).mock.calls[0][0]).toMatchObject({
        medioPago: 'fiado', clienteId: 'c1', totalEsperado: 1000,
      });
      expect(await screen.findByText('Venta por $1.000 completada (Fiado a Eva Pérez).')).toBeInTheDocument();
    });

    it('si el cliente no existe, lo crea ahí mismo y queda elegido', async () => {
      vi.mocked(getClientes).mockResolvedValue([]);
      vi.mocked(createCliente).mockResolvedValue(cliente('c9', 'Rosa'));
      await abrirFiado();
      await userEvent.type(await screen.findByLabelText('Buscar cliente'), 'Rosa');
      await userEvent.click(screen.getByRole('button', { name: 'Crear cliente nuevo' }));
      expect(screen.getByLabelText('Nombre')).toHaveValue('Rosa');
      await userEvent.type(screen.getByLabelText('Teléfono (opcional)'), '912345678');
      await userEvent.click(screen.getByRole('button', { name: 'Crear y elegir' }));
      expect(vi.mocked(createCliente).mock.calls[0][0]).toMatchObject({
        razonSocial: 'Rosa', telefono: '912345678', tipo: 'persona',
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Confirmar fiado' }));
      await waitFor(() => expect(createVenta).toHaveBeenCalled());
      expect(vi.mocked(createVenta).mock.calls[0][0]).toMatchObject({ clienteId: 'c9' });
    });

    it('si no se puede crear el cliente, dice por qué', async () => {
      vi.mocked(getClientes).mockResolvedValue([]);
      vi.mocked(createCliente).mockRejectedValue(new Error('Ya existe un cliente con ese RUT'));
      await abrirFiado();
      await userEvent.click(await screen.findByRole('button', { name: 'Crear cliente nuevo' }));
      await userEvent.type(screen.getByLabelText('Nombre'), 'Rosa');
      await userEvent.click(screen.getByRole('button', { name: 'Crear y elegir' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un cliente con ese RUT');
    });
  });

  describe('búsqueda', () => {
    const buscar = (texto: string) =>
      userEvent.type(screen.getByPlaceholderText(/Escanear código/), texto);
    const enCarrito = (texto: string) => screen.queryByRole('heading', { name: texto, level: 4 });

    beforeEach(() => {
      vi.mocked(getProductos).mockResolvedValue([
        { ...martillo, id: 'p0', code: '555', name: 'Martillo 111' },
        martillo,
        { ...martillo, id: 'p2', code: '222', name: 'Sierra', stock: 0 },
      ]);
    });

    it('un código exacto agrega ese producto', async () => {
      await abrir();
      await buscar('111{Enter}');
      expect(enCarrito('Martillo')).toBeInTheDocument();
      expect(enCarrito('Martillo 111')).not.toBeInTheDocument();
    });

    it('un nombre muestra la lista para elegir y no agrega nada', async () => {
      await abrir();
      await buscar('martillo{Enter}');
      expect(screen.getByText('El carrito está vacío')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /Martillo/ })).toHaveLength(2);

      await userEvent.click(screen.getByRole('button', { name: /Martillo 111/ }));
      expect(enCarrito('Martillo 111')).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/Escanear código/)).toHaveValue('');
    });

    it('un código sin stock lo explica', async () => {
      await abrir();
      await buscar('222{Enter}');
      expect(screen.getByText('"Sierra" no tiene stock')).toBeInTheDocument();
    });

    it('sin coincidencias lo avisa', async () => {
      await abrir();
      await buscar('zzz{Enter}');
      expect(screen.getByText('Producto no encontrado')).toBeInTheDocument();
    });
  });
});
