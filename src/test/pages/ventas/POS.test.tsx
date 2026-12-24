import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
vi.mock('@/services/impresoraService', () => ({ imprimirVenta: vi.fn() }));
vi.mock('@/services/clientesService', () => ({ getClientes: vi.fn(), createCliente: vi.fn() }));
vi.mock('@/services/sesionService', () => ({ getSesion: vi.fn() }));

import { getProductos } from '@/services/productosService';
import { createVenta } from '@/services/ventasService';
import { imprimirVenta } from '@/services/impresoraService';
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
  vi.mocked(imprimirVenta).mockResolvedValue();
  vi.mocked(getSesion).mockResolvedValue({ id: 'u1', usuario: 'ana', nombre: 'Ana', rol: 'seller' });
});

describe('POS', () => {
  it('envía el tipo de precio y el total mostrado, no el precio', async () => {
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: 'Mayorista' }));
    await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    await userEvent.click(screen.getByRole('button', { name: /Tarjeta \(F9\)/ }));

    await waitFor(() => expect(createVenta).toHaveBeenCalled());
    expect(vi.mocked(createVenta).mock.calls[0][0]).toMatchObject({
      items: [{ productoId: 'p1', cantidad: 1 }],
      tipoPrecio: 'mayorista',
      totalEsperado: 900,
    });
    expect(vi.mocked(createVenta).mock.calls[0][0].items[0]).not.toHaveProperty('precioUnitario');
  });

  it('no cobra un producto que no tiene precio mayorista', async () => {
    vi.mocked(getProductos).mockResolvedValue([{ ...martillo, priceWholesale: 0 }]);
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    expect(screen.getByRole('button', { name: /Efectivo \(F8\)/ })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Mayorista' }));
    expect(screen.getByText('No tiene precio mayorista')).toBeInTheDocument();
    for (const medio of [/Efectivo \(F8\)/, 'Efectivo + tarjeta', /Tarjeta \(F9\)/, 'Transferencia', 'Fiado']) {
      expect(screen.getByRole('button', { name: medio })).toBeDisabled();
    }
  });

  it('si los precios cambiaron, avisa y actualiza el carrito', async () => {
    const respuesta = { status: 400, data: { error: 'Los precios cambiaron' } } as AxiosResponse;
    vi.mocked(createVenta).mockRejectedValue(
      new AxiosError('x', undefined, undefined, undefined, respuesta),
    );
    await abrir();
    await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    vi.mocked(getProductos).mockResolvedValue([{ ...martillo, priceRetail: 1200 }]);
    await userEvent.click(screen.getByRole('button', { name: /Tarjeta \(F9\)/ }));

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

  describe('efectivo y pago mixto', () => {
    const conTotal = async (precio: number) => {
      vi.mocked(getProductos).mockResolvedValue([{ ...martillo, priceRetail: precio }]);
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    };
    const escribir = async (campo: string, texto: string) => {
      await userEvent.clear(screen.getByLabelText(campo));
      if (texto) await userEvent.type(screen.getByLabelText(campo), texto);
    };
    const confirmar = () => screen.getByRole('button', { name: 'Confirmar venta' });
    const enviado = async () => {
      await userEvent.click(confirmar());
      await waitFor(() => expect(createVenta).toHaveBeenCalled());
      return vi.mocked(createVenta).mock.calls[0][0];
    };

    it('en efectivo pide el total redondeado y calcula el vuelto con eso', async () => {
      await conTotal(1662);
      await userEvent.click(screen.getByRole('button', { name: /Efectivo \(F8\)/ }));
      expect(screen.getByText('$1.660')).toBeInTheDocument();
      expect(screen.getByText(/Redondeado desde \$1\.662/)).toBeInTheDocument();
      await escribir('Monto recibido', '1650');
      expect(confirmar()).toBeDisabled();
      await escribir('Monto recibido', '2000');
      expect(screen.getByText('$340')).toBeInTheDocument();
      expect(await enviado()).toMatchObject({ medioPago: 'efectivo', totalEsperado: 1662, montoRecibido: 2000 });
      expect(await screen.findByText('Venta por $1.660 completada (Efectivo).')).toBeInTheDocument();
    });

    it('al escribir lo que va con tarjeta, calcula el resto en efectivo', async () => {
      await conTotal(1662);
      await userEvent.click(screen.getByRole('button', { name: 'Efectivo + tarjeta' }));
      expect(confirmar()).toBeDisabled();
      await escribir('Con tarjeta', '1.000');
      expect(screen.getByLabelText('En efectivo')).toHaveValue('660');
      await escribir('Efectivo recibido (opcional)', '700');
      expect(screen.getByText('$40')).toBeInTheDocument();
      expect(await enviado()).toMatchObject({
        medioPago: 'mixto', totalEsperado: 1662, montoTarjeta: 1000, montoRecibido: 700,
      });
      expect(await screen.findByText('Venta por $1.660 completada (Efectivo + tarjeta).')).toBeInTheDocument();
    });

    it('al escribir lo que va en efectivo, el resto exacto va a la tarjeta', async () => {
      await conTotal(1662);
      await userEvent.click(screen.getByRole('button', { name: 'Efectivo + tarjeta' }));
      await escribir('En efectivo', '500');
      expect(screen.getByLabelText('Con tarjeta')).toHaveValue('1.162');
      const venta = await enviado();
      expect(venta).toMatchObject({ montoTarjeta: 1162 });
      expect(venta.montoRecibido).toBeUndefined();
    });

    it.each([
      ['Con tarjeta', '1662'], ['Con tarjeta', '0'], ['Con tarjeta', '1658'], ['Con tarjeta', 'x'],
      ['En efectivo', '505'], ['En efectivo', '1670'], ['En efectivo', '0'],
    ])('no confirma con %s = %s', async (campo, texto) => {
      await conTotal(1662);
      await userEvent.click(screen.getByRole('button', { name: 'Efectivo + tarjeta' }));
      await escribir(campo, texto);
      expect(confirmar()).toBeDisabled();
    });

    it('no confirma si el efectivo recibido no alcanza', async () => {
      await conTotal(1662);
      await userEvent.click(screen.getByRole('button', { name: 'Efectivo + tarjeta' }));
      await escribir('Con tarjeta', '1000');
      await escribir('Efectivo recibido (opcional)', '600');
      expect(confirmar()).toBeDisabled();
      expect(screen.getByText('Faltan $60')).toBeInTheDocument();
    });
  });

  describe('cantidades', () => {
    const cantidad = () => screen.getByLabelText('Cantidad de Martillo');
    const escribir = async (texto: string) => {
      await userEvent.clear(cantidad());
      await userEvent.type(cantidad(), texto);
    };
    const tarjeta = () => screen.getByRole('button', { name: /Tarjeta \(F9\)/ });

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

    it.each(['0', '1,5', 'x'])('con la cantidad %s de un producto por unidad no deja cobrar', async (texto) => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await escribir(texto);
      expect(cantidad()).toHaveValue(texto);
      expect(cantidad()).toBeInvalid();
      expect(tarjeta()).toBeDisabled();
      await escribir('3');
      expect(tarjeta()).toBeEnabled();
    });

    it('los botones suman y restan de a uno', async () => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await escribir('9');
      await userEvent.click(screen.getByRole('button', { name: '+' }));
      expect(cantidad()).toHaveValue('10');
      await userEvent.click(screen.getByRole('button', { name: '-' }));
      expect(cantidad()).toHaveValue('9');
    });
  });

  describe('atajos', () => {
    it('F8 abre el cobro en efectivo y F9 cobra con tarjeta, como sus botones', async () => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await userEvent.keyboard('{F8}');
      expect(screen.getByLabelText('Monto recibido')).toBeInTheDocument();
      // Con una ventana abierta, F9 no cobra por detrás.
      await userEvent.keyboard('{F9}');
      expect(createVenta).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

      await userEvent.keyboard('{F9}');
      await waitFor(() => expect(createVenta).toHaveBeenCalledTimes(1));
      expect(vi.mocked(createVenta).mock.calls[0][0]).toMatchObject({ medioPago: 'tarjeta' });
    });

    it('con el carrito vacío no hacen nada', async () => {
      await abrir();
      await userEvent.keyboard('{F8}{F9}');
      expect(screen.queryByLabelText('Monto recibido')).not.toBeInTheDocument();
      expect(createVenta).not.toHaveBeenCalled();
    });

    it('mantener F9 apretada cobra una sola vez', async () => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      fireEvent.keyDown(window, { key: 'F9', repeat: true });
      expect(createVenta).not.toHaveBeenCalled();
    });
  });

  describe('ticket', () => {
    const vender = async () => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await userEvent.click(screen.getByRole('button', { name: /Tarjeta \(F9\)/ }));
    };

    it('al vender pide el ticket de esa venta', async () => {
      await vender();
      await waitFor(() => expect(imprimirVenta).toHaveBeenCalledWith('v1'));
    });

    it('si la impresora falla, la venta queda hecha y lo dice', async () => {
      vi.mocked(imprimirVenta).mockRejectedValue(new Error('La impresora no tiene papel'));
      await vender();
      expect(await screen.findByText(/La venta quedó guardada, pero no salió el ticket.*no tiene papel/)).toBeInTheDocument();
      expect(screen.getByText('El carrito está vacío')).toBeInTheDocument();
    });

    it('si la venta falla, no imprime nada', async () => {
      vi.mocked(createVenta).mockRejectedValue(new Error('x'));
      await vender();
      await screen.findByText('Error al procesar la venta');
      expect(imprimirVenta).not.toHaveBeenCalled();
    });
  });

  it('no muestra botones para lo que todavía no existe', async () => {
    await abrir();
    expect(screen.queryByTitle(/Conectar Cajón/)).not.toBeInTheDocument();
  });

  describe('vender sin stock', () => {
    const cobrar = () => screen.getByRole('button', { name: /Tarjeta \(F9\)/ });

    it('al pasarse del stock pide confirmar que el producto está, y se lo dice al servidor', async () => {
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await userEvent.clear(screen.getByLabelText('Cantidad de Martillo'));
      await userEvent.type(screen.getByLabelText('Cantidad de Martillo'), '12');
      expect(screen.getByText(/figuran solo 10 und/)).toBeInTheDocument();
      expect(cobrar()).toBeDisabled();

      await userEvent.click(screen.getByRole('button', { name: 'Está aquí, vender igual' }));
      await userEvent.click(cobrar());
      await waitFor(() => expect(createVenta).toHaveBeenCalled());
      expect(vi.mocked(createVenta).mock.calls[0][0].items).toEqual([{ productoId: 'p1', cantidad: 12, sinStock: true }]);
    });

    it('confirmar no deja pasar una cantidad mal escrita', async () => {
      vi.mocked(getProductos).mockResolvedValue([{ ...martillo, stock: 0 }]);
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Está aquí, vender igual' }));
      expect(cobrar()).toBeEnabled();
      await userEvent.clear(screen.getByLabelText('Cantidad de Martillo'));
      expect(cobrar()).toBeDisabled();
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

  describe('descuento', () => {
    const conMartillo = async (rol: 'admin' | 'seller') => {
      vi.mocked(getSesion).mockResolvedValue({ id: 'u1', usuario: 'ana', nombre: 'Ana', rol });
      vi.mocked(getProductos).mockResolvedValue([{ ...martillo, priceRetail: 990 }]);
      await abrir();
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
    };
    const aplicar = async (tipo: string, valor: string) => {
      await userEvent.click(await screen.findByRole('button', { name: /^Descuento/ }));
      await userEvent.click(screen.getByRole('radio', { name: tipo }));
      await userEvent.clear(screen.getByLabelText('Descuento'));
      await userEvent.type(screen.getByLabelText('Descuento'), valor);
      await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    };
    const cobrar = async () => {
      await userEvent.click(screen.getByRole('button', { name: /Tarjeta \(F9\)/ }));
      await waitFor(() => expect(createVenta).toHaveBeenCalled());
      return vi.mocked(createVenta).mock.calls[0][0];
    };

    it('en porcentaje cobra pesos enteros y no queda puesto para la venta siguiente', async () => {
      await conMartillo('admin');
      await aplicar('Porcentaje (%)', '12,5');
      expect(screen.getByText('-$124')).toBeInTheDocument();
      expect(await cobrar()).toMatchObject({ descuentoTipo: 'percent', descuentoValor: 12.5, totalEsperado: 866 });

      await userEvent.click(await screen.findByRole('button', { name: /Martillo/ }));
      expect(screen.queryByText(/^-\$/)).not.toBeInTheDocument();
    });

    it('en pesos descuenta el monto', async () => {
      await conMartillo('admin');
      await aplicar('Monto en pesos ($)', '90');
      expect(await cobrar()).toMatchObject({ descuentoTipo: 'fixed', descuentoValor: 90, totalEsperado: 900 });
    });

    it.each([
      ['Porcentaje (%)', '101'],
      ['Porcentaje (%)', '0'],
      ['Porcentaje (%)', '1,555'],
      ['Monto en pesos ($)', '991'],
      ['Monto en pesos ($)', '10,5'],
    ])('%s no acepta %s', async (tipo, valor) => {
      await conMartillo('admin');
      await aplicar(tipo, valor);
      expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled();
    });

    it('en pesos entiende el punto de los miles', async () => {
      await conMartillo('admin');
      await userEvent.clear(screen.getByLabelText('Cantidad de Martillo'));
      await userEvent.type(screen.getByLabelText('Cantidad de Martillo'), '10');
      await aplicar('Monto en pesos ($)', '1.500');
      expect(await cobrar()).toMatchObject({ descuentoValor: 1500, totalEsperado: 8400 });
    });

    it('se puede quitar, y vaciar el carrito también lo quita', async () => {
      await conMartillo('admin');
      await aplicar('Porcentaje (%)', '10');
      await userEvent.click(screen.getByRole('button', { name: /^Descuento/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Quitar' }));
      expect(screen.queryByText('-$99')).not.toBeInTheDocument();

      await aplicar('Porcentaje (%)', '10');
      await userEvent.click(screen.getByRole('button', { name: 'Quitar Martillo' }));
      await userEvent.click(screen.getByRole('button', { name: /Martillo/ }));
      expect(screen.queryByText('-$99')).not.toBeInTheDocument();
    });

    it('un vendedor no ve el botón, porque solo un administrador puede descontar', async () => {
      await conMartillo('seller');
      expect(screen.queryByRole('button', { name: /^Descuento/ })).not.toBeInTheDocument();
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

    it('un código sin stock entra al carrito, pero hay que confirmar que está', async () => {
      await abrir();
      await buscar('222{Enter}');
      expect(enCarrito('Sierra')).toBeInTheDocument();
      expect(screen.getByText(/figura sin stock/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Tarjeta \(F9\)/ })).toBeDisabled();
    });

    it('la lista muestra primero lo que tiene stock', async () => {
      vi.mocked(getProductos).mockResolvedValue([{ ...martillo, id: 'p2', name: 'Martillo A', stock: 0 }, martillo]);
      await abrir();
      const nombres = screen.getAllByRole('button', { name: /Martillo/ }).map((b) => b.textContent);
      expect(nombres[0]).toContain('Stock: 10');
      expect(nombres[1]).toContain('Sin stock');
    });

    it('sin coincidencias lo avisa', async () => {
      await abrir();
      await buscar('zzz{Enter}');
      expect(screen.getByText('Producto no encontrado')).toBeInTheDocument();
    });
  });
});
