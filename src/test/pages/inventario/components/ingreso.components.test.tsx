import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, type AxiosResponse } from 'axios';
import IngresoModal from '@/pages/inventario/components/IngresoModal';
import IngresosPanel from '@/pages/inventario/components/IngresosPanel';
import { mockProductos } from '@/mock/productos';
import { createIngreso } from '@/services/ingresosService';
import { getProveedores } from '@/services/proveedoresService';
import type { Ingreso, Producto, Proveedor } from '@/types';

vi.mock('@/services/ingresosService', () => ({ getIngresos: vi.fn(), createIngreso: vi.fn() }));
vi.mock('@/services/proveedoresService', () => ({ getProveedores: vi.fn() }));

const proveedor: Proveedor = {
  id: 'prov-1', rut: '', razonSocial: 'Proveedor Uno', contacto: '', telefono: '', email: '', createdAt: '',
};
const producto = (id: string, name: string, cambios: Partial<Producto> = {}): Producto => ({
  ...mockProductos[0], id, code: `cod-${id}`, name, stock: 10, priceBuy: 1000, proveedorId: null, ...cambios,
});
const martillo = producto('m', 'Martillo');
const clavos = producto('c', 'Clavos', { unidad: 'kilo', priceBuy: 120, stock: 2.5 });

function abrir(inicial: Producto | null = null, productos = [martillo, clavos]) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <IngresoModal producto={inicial} productos={productos} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}
const buscar = (texto: string) => userEvent.type(screen.getByLabelText('Agregar producto'), texto);
const escribir = async (campo: string, texto: string) => {
  await userEvent.clear(screen.getByLabelText(campo));
  if (texto) await userEvent.type(screen.getByLabelText(campo), texto);
};
const elegirProveedor = async () => {
  await screen.findByRole('option', { name: 'Proveedor Uno' });
  await userEvent.selectOptions(screen.getByLabelText('Proveedor'), 'prov-1');
};
const guardar = () => screen.getByRole('button', { name: 'Registrar ingreso' });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getProveedores).mockResolvedValue([proveedor]);
  vi.mocked(createIngreso).mockResolvedValue({ id: 'i1' });
});

describe('IngresoModal', () => {
  it('registra una factura con varios productos, agregados por código o por nombre', async () => {
    const onClose = abrir();
    expect(guardar()).toBeDisabled();
    await elegirProveedor();
    await buscar('cod-m{Enter}');
    await buscar('clav');
    await userEvent.click(screen.getByRole('button', { name: /Clavos/ }));
    await escribir('Cantidad de Martillo', '4');
    await escribir('Costo de Martillo', '3500');
    await escribir('Cantidad de Clavos', '1.5');
    await escribir('N° de factura (opcional)', ' F-001 ');
    await escribir('Fecha', '2026-05-20');

    expect(screen.getByText('Stock: 10 und → 14 und')).toBeInTheDocument();
    expect(screen.getByText('Stock: 2,5 kg → 4 kg')).toBeInTheDocument();
    expect(screen.getByText('$14.180')).toBeInTheDocument();

    await userEvent.click(guardar());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(vi.mocked(createIngreso).mock.calls[0][0]).toEqual({
      proveedorId: 'prov-1',
      fecha: '2026-05-20',
      numeroDocumento: 'F-001',
      notas: '',
      items: [
        { productoId: 'm', cantidad: 4, costoUnitario: 3500 },
        { productoId: 'c', cantidad: 1.5, costoUnitario: 120 },
      ],
    });
  });

  it('escanear dos veces el mismo producto suma uno, y se puede quitar', async () => {
    abrir();
    await buscar('cod-m{Enter}');
    await buscar('cod-m{Enter}');
    expect(screen.getByLabelText('Cantidad de Martillo')).toHaveValue(2);
    expect(createIngreso).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Martillo' }));
    expect(screen.queryByLabelText('Cantidad de Martillo')).not.toBeInTheDocument();
  });

  it('desde la fila de un producto parte con él, su costo, su proveedor habitual y la fecha de hoy', async () => {
    abrir({ ...martillo, proveedorId: 'prov-1' });
    await screen.findByRole('option', { name: 'Proveedor Uno' });
    const hoy = new Date();
    const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    expect(screen.getByLabelText('Costo de Martillo')).toHaveValue(1000);
    expect(screen.getByLabelText('Proveedor')).toHaveValue('prov-1');
    expect(screen.getByLabelText('Fecha')).toHaveValue(fecha);
    expect(guardar()).toBeEnabled();
  });

  it('indica que el costo es neto, y avisa si no encuentra el producto', async () => {
    abrir(martillo);
    expect(screen.getByText(/neto, sin IVA/i)).toBeInTheDocument();
    await buscar('zzz');
    expect(screen.getByText(/Ningún producto coincide/)).toBeInTheDocument();
  });

  it.each([
    ['Cantidad de Martillo', '0'], ['Cantidad de Martillo', '1.5'], ['Cantidad de Martillo', ''],
    ['Costo de Martillo', '-1'], ['Costo de Martillo', ''],
  ])('no guarda con %s = «%s»', async (campo, texto) => {
    abrir(martillo);
    await elegirProveedor();
    expect(guardar()).toBeEnabled();
    await escribir(campo, texto);
    expect(guardar()).toBeDisabled();
  });

  it.each([
    [new AxiosError('x', undefined, undefined, undefined, { status: 400, data: { error: 'Proveedor no encontrado' } } as AxiosResponse), /Proveedor no encontrado/],
    [new AxiosError('timeout'), /revisa los últimos ingresos/i],
  ])('si falla lo explica y conserva lo escrito', async (error, texto) => {
    vi.mocked(createIngreso).mockRejectedValue(error);
    const onClose = abrir(martillo);
    await elegirProveedor();
    await escribir('Cantidad de Martillo', '7');
    await userEvent.click(guardar());
    expect(await screen.findByRole('alert')).toHaveTextContent(texto);
    expect(screen.getByLabelText('Cantidad de Martillo')).toHaveValue(7);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('con varios productos escritos, pregunta antes de cerrar', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const onClose = abrir(martillo);
    await buscar('cod-c{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).not.toHaveBeenCalled();
    confirmar.mockReturnValue(true);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('sin proveedores explica dónde crearlos', async () => {
    vi.mocked(getProveedores).mockResolvedValue([]);
    abrir(martillo);
    expect(await screen.findByText(/no hay proveedores/i)).toBeInTheDocument();
    expect(guardar()).toBeDisabled();
  });
});

describe('IngresosPanel', () => {
  const ingreso: Ingreso = {
    id: 'c1',
    proveedorId: 'prov-1',
    proveedorNombre: 'Proveedor Uno',
    fecha: '2026-05-20',
    numeroDocumento: 'F-001',
    notas: '',
    total: 15200,
    items: [
      { productoId: 'a', productoNombre: 'Martillo', unidad: 'unidad', cantidad: 4, costoUnitario: 3500, total: 14000 },
      { productoId: 'b', productoNombre: 'Clavos', unidad: 'kilo', cantidad: 10, costoUnitario: 120, total: 1200 },
    ],
  };

  it('muestra los productos de un ingreso, cada uno en su unidad', () => {
    render(<IngresosPanel ingresos={[ingreso]} estado="success" onOpenIngreso={vi.fn()} />);
    expect(screen.getByText('Martillo, Clavos')).toBeInTheDocument();
    expect(screen.getByText('+4 und · +10 kg')).toBeInTheDocument();
    expect(screen.getByText(/Factura\/OC F-001/)).toBeInTheDocument();
  });

  it('una factura larga resume la cantidad de productos', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => ({ ...ingreso.items[0], productoId: id }));
    render(<IngresosPanel ingresos={[{ ...ingreso, items }]} estado="success" />);
    expect(screen.getByText('4 productos')).toBeInTheDocument();
  });

  it.each([
    ['success', /aún no hay ingresos/i],
    ['pending', /cargando ingresos/i],
    ['error', /no se pudieron cargar los ingresos/i],
  ] as const)('sin ingresos y estado %s muestra el mensaje correcto', (estado, texto) => {
    render(<IngresosPanel ingresos={[]} estado={estado} onOpenIngreso={vi.fn()} />);
    expect(screen.getByText(texto)).toBeInTheDocument();
  });
});
