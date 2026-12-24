import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { AxiosError, type AxiosResponse } from 'axios';
import { useIngreso } from '@/pages/inventario/hooks/useIngreso';
import { useProductosQuery } from '@/hooks/queries/useProductosQuery';
import { mockProductos } from '@/mock/productos';
import type { Ingreso, Producto, Proveedor } from '@/types';

vi.mock('@/services/ingresosService', () => ({
  getIngresos: vi.fn(),
  createIngreso: vi.fn(),
}));
vi.mock('@/services/proveedoresService', () => ({
  getProveedores: vi.fn(),
  createProveedor: vi.fn(),
  updateProveedor: vi.fn(),
  deleteProveedor: vi.fn(),
}));
vi.mock('@/services/productosService', () => ({
  getProductos: vi.fn(),
  createProducto: vi.fn(),
  updateProducto: vi.fn(),
  deleteProducto: vi.fn(),
  bulkImportProductos: vi.fn(),
}));

import { getIngresos, createIngreso } from '@/services/ingresosService';
import { getProveedores } from '@/services/proveedoresService';
import { getProductos } from '@/services/productosService';

const proveedor: Proveedor = {
  id: 'prov-1',
  rut: '',
  razonSocial: 'Proveedor Uno',
  contacto: '',
  telefono: '',
  email: '',
  createdAt: '2026-05-01T00:00:00Z',
};

const ingreso: Ingreso = {
  id: 'compra-1',
  proveedorId: 'prov-1',
  proveedorNombre: 'Proveedor Uno',
  fecha: '2026-05-20',
  numeroDocumento: 'F-001',
  notas: '',
  total: 5000,
  items: [
    { productoId: '1', productoNombre: 'Taladro', unidad: 'unidad', cantidad: 5, costoUnitario: 1000, total: 5000 },
  ],
};

const evento = { preventDefault: () => {} };

async function setup(productos?: Producto[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  const vista = renderHook(
    () => {
      const { data = [] } = useProductosQuery();
      return { productos: data, ...useIngreso(productos ?? data) };
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(vista.result.current.productos.length).toBeGreaterThan(0);
    expect(vista.result.current.proveedores).toHaveLength(1);
  });
  return vista;
}

type Vista = Awaited<ReturnType<typeof setup>>['result'];

function completar(result: Vista, cambios = {}) {
  act(() => result.current.handleOpenIngresoModal(mockProductos[0]));
  act(() =>
    result.current.setIngresoFormData((prev) => ({
      ...prev,
      proveedorId: 'prov-1',
      quantity: 5,
      unitCost: 1000,
      invoiceNumber: 'F-001',
      date: '2026-05-20',
      notes: 'Reposición',
      ...cambios,
    })),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getProductos).mockResolvedValue(mockProductos);
  vi.mocked(getProveedores).mockResolvedValue([proveedor]);
  vi.mocked(getIngresos).mockResolvedValue([]);
  vi.mocked(createIngreso).mockResolvedValue({ id: ingreso.id });
});

describe('useIngreso', () => {
  it('muestra los ingresos guardados en la API', async () => {
    vi.mocked(getIngresos).mockResolvedValue([ingreso]);
    const { result } = await setup();
    await waitFor(() => expect(result.current.ingresos).toEqual([ingreso]));
  });

  it('abre el modal con el producto elegido, su costo y la fecha de hoy', async () => {
    const { result } = await setup();
    const producto = mockProductos[3];
    expect(result.current.isIngresoModalOpen).toBe(false);

    act(() => result.current.handleOpenIngresoModal(producto));

    const hoy = new Date();
    const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    expect(result.current.isIngresoModalOpen).toBe(true);
    expect(result.current.ingresoFormData).toEqual({
      proveedorId: '',
      productId: producto.id,
      quantity: 1,
      unitCost: producto.priceBuy,
      invoiceNumber: '',
      date: fecha,
      notes: '',
    });
  });

  it('sin producto elegido usa el primero de la lista', async () => {
    const { result } = await setup();
    act(() => result.current.handleOpenIngresoModal());
    expect(result.current.ingresoFormData.productId).toBe(mockProductos[0].id);
  });

  it('propone el proveedor habitual del producto', async () => {
    const producto = { ...mockProductos[0], proveedorId: 'prov-1' };
    const { result } = await setup([producto]);
    act(() => result.current.handleOpenIngresoModal(producto));
    expect(result.current.ingresoFormData.proveedorId).toBe('prov-1');
  });

  it('al cambiar de producto propone su precio de compra', async () => {
    const { result } = await setup();
    const producto = mockProductos[5];
    act(() => result.current.handleIngresoProductChange(producto.id));
    expect(result.current.ingresoFormData.productId).toBe(producto.id);
    expect(result.current.ingresoFormData.unitCost).toBe(producto.priceBuy);
  });

  it('calcula el stock proyectado y el total', async () => {
    const { result } = await setup();
    completar(result, { quantity: 10, unitCost: 2000 });
    expect(result.current.projectedStock).toBe(mockProductos[0].stock + 10);
    expect(result.current.ingresoTotal).toBe(20000);
  });

  it('envía el ingreso, cierra el modal y refresca productos e ingresos', async () => {
    const { result } = await setup();
    completar(result);
    vi.mocked(getProductos).mockResolvedValue([{ ...mockProductos[0], stock: 99 }]);
    vi.mocked(getIngresos).mockResolvedValue([ingreso]);

    await act(() => result.current.handleSaveIngreso(evento));

    expect(vi.mocked(createIngreso).mock.calls[0][0]).toEqual({
      proveedorId: 'prov-1',
      fecha: '2026-05-20',
      numeroDocumento: 'F-001',
      notas: 'Reposición',
      items: [{ productoId: mockProductos[0].id, cantidad: 5, costoUnitario: 1000 }],
    });
    expect(result.current.isIngresoModalOpen).toBe(false);
    await waitFor(() => {
      expect(result.current.productos[0].stock).toBe(99);
      expect(result.current.ingresos).toEqual([ingreso]);
    });
  });

  it('si la API rechaza el ingreso, muestra el error y el stock no cambia', async () => {
    const respuesta = { status: 400, data: { error: 'Proveedor no encontrado' } } as AxiosResponse;
    vi.mocked(createIngreso).mockRejectedValue(
      new AxiosError('fallo', undefined, undefined, undefined, respuesta),
    );
    const { result } = await setup();
    completar(result);

    await act(() => result.current.handleSaveIngreso(evento));

    expect(result.current.ingresoError).toBe('Proveedor no encontrado');
    expect(result.current.isIngresoModalOpen).toBe(true);
    expect(result.current.productos[0].stock).toBe(mockProductos[0].stock);
  });

  it('si no hay respuesta, pide revisar antes de reintentar', async () => {
    vi.mocked(createIngreso).mockRejectedValue(new AxiosError('timeout'));
    const { result } = await setup();
    completar(result);

    await act(() => result.current.handleSaveIngreso(evento));

    expect(result.current.ingresoError).toMatch(/revisa los últimos ingresos/i);
  });

  it('al abrir de nuevo el modal borra el error anterior', async () => {
    vi.mocked(createIngreso).mockRejectedValue(new Error('fallo'));
    const { result } = await setup();
    completar(result);
    await act(() => result.current.handleSaveIngreso(evento));
    expect(result.current.ingresoError).toBe('fallo');

    act(() => result.current.handleOpenIngresoModal());
    expect(result.current.ingresoError).toBeNull();
  });

  it.each([{ quantity: 0 }, { proveedorId: '' }])('no envía un formulario incompleto: %o', async (cambios) => {
    const { result } = await setup();
    completar(result, cambios);
    await act(() => result.current.handleSaveIngreso(evento));
    expect(createIngreso).not.toHaveBeenCalled();
  });
});
