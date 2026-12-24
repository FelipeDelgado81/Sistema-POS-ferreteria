import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Inventario from '@/pages/inventario/Inventario';
import { mockProductos } from '@/mock/productos';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ esAdmin: true }) }));
vi.mock('@/services/ingresosService', () => ({ getIngresos: vi.fn().mockResolvedValue([]) }));
vi.mock('@/services/proveedoresService', () => ({ getProveedores: vi.fn().mockResolvedValue([]) }));
vi.mock('@/services/productosService', () => ({
  getProductos: vi.fn(),
  createProducto: vi.fn(),
  deleteProducto: vi.fn(),
}));
import { createProducto, deleteProducto, getProductos } from '@/services/productosService';

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Inventario />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.mocked(getProductos).mockReset().mockResolvedValue([mockProductos[0]]);
});

describe('errores en Inventario', () => {
  it('avisa si no se pudo cargar la lista', async () => {
    vi.mocked(getProductos).mockRejectedValue(new Error('No se pudo consultar la base de datos'));
    abrir();
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo consultar la base de datos');
  });

  it('al guardar muestra el motivo en la ventana, y se limpia al volver a abrirla', async () => {
    vi.mocked(createProducto).mockRejectedValue(new Error('Ya existe un registro con ese código'));
    abrir();
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo Producto' }));
    const [nombre, codigo] = screen.getAllByRole('textbox').slice(-2);
    await userEvent.type(nombre, 'Sierra');
    await userEvent.type(codigo, '1{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un registro con ese código');

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Nuevo Producto' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('al borrar cierra la confirmación y muestra el motivo', async () => {
    vi.mocked(deleteProducto).mockRejectedValue(new Error('Hay otros registros relacionados'));
    abrir();
    await userEvent.click(await screen.findByTitle('Eliminar producto'));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Hay otros registros relacionados');
    await waitFor(() => expect(screen.queryByText('¿Eliminar producto?')).not.toBeInTheDocument());
  });
});
