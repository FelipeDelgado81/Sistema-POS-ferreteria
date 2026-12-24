import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Proveedores from '@/pages/proveedores/Proveedores';

const sesion = vi.hoisted(() => ({ esAdmin: true }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => sesion }));
vi.mock('@/services/productosService', () => ({ getProductos: vi.fn().mockResolvedValue([]) }));
vi.mock('@/services/proveedoresService', () => ({
  getProveedores: vi.fn().mockResolvedValue([
    { id: 'p1', razonSocial: 'Uno', rut: '', contacto: '', telefono: '', email: '', createdAt: '' },
    { id: 'p2', razonSocial: 'Dos', rut: '', contacto: '', telefono: '', email: '', createdAt: '' },
  ]),
}));

const abrir = () =>
  render(<QueryClientProvider client={new QueryClient()}><Proveedores /></QueryClientProvider>);

beforeEach(() => {
  sesion.esAdmin = true;
});

it('«Ingresar factura» abre el ingreso con ese proveedor elegido', async () => {
  abrir();
  await userEvent.click((await screen.findAllByRole('button', { name: 'Ingresar factura' }))[1]);
  expect(screen.getByLabelText('Proveedor')).toHaveValue('p2');
});

it('un vendedor no puede ingresar facturas', async () => {
  sesion.esAdmin = false;
  abrir();
  await screen.findByText('Uno');
  expect(screen.queryByRole('button', { name: 'Ingresar factura' })).not.toBeInTheDocument();
});
