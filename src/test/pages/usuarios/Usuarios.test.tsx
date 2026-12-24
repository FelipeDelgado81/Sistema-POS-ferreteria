import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Usuarios from '@/pages/usuarios/Usuarios';
import { createUsuario, getUsuarios, updateUsuario } from '@/services/usuariosService';

vi.mock('@/services/usuariosService', () => ({ getUsuarios: vi.fn(), createUsuario: vi.fn(), updateUsuario: vi.fn() }));

const beto = { id: 'u2', usuario: 'beto', nombre: 'Beto', rol: 'seller' as const, activo: true };

beforeEach(() => {
  vi.mocked(getUsuarios).mockResolvedValue([beto]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Usuarios />
    </QueryClientProvider>,
  );
});

it('crea un vendedor', async () => {
  vi.mocked(createUsuario).mockResolvedValue({ ...beto, id: 'u3' });
  await userEvent.click(screen.getByRole('button', { name: 'Nuevo Usuario' }));
  await userEvent.type(screen.getByLabelText('Nombre'), 'Caro');
  await userEvent.type(screen.getByLabelText('Usuario'), 'caro');
  await userEvent.type(screen.getByLabelText('Contraseña'), 'martillo-7{Enter}');
  await waitFor(() => expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument());
  expect(vi.mocked(createUsuario).mock.calls[0][0]).toEqual({
    nombre: 'Caro', usuario: 'caro', rol: 'seller', password: 'martillo-7', activo: true,
  });
});

it('desactiva a un vendedor sin pedir su contraseña', async () => {
  vi.mocked(updateUsuario).mockResolvedValue({ ...beto, activo: false });
  await userEvent.click(await screen.findByRole('button', { name: 'Editar Beto' }));
  expect(screen.getByLabelText('Usuario')).toBeDisabled();
  await userEvent.click(screen.getByLabelText('Puede entrar al sistema'));
  await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(updateUsuario).toHaveBeenCalled());
  expect(vi.mocked(updateUsuario).mock.calls[0]).toEqual([
    'u2', { nombre: 'Beto', usuario: 'beto', rol: 'seller', password: '', activo: false },
  ]);
});

it('muestra el motivo si no se pudo guardar', async () => {
  vi.mocked(createUsuario).mockRejectedValue(new Error('Ya existe un usuario con ese nombre'));
  await userEvent.click(screen.getByRole('button', { name: 'Nuevo Usuario' }));
  await userEvent.type(screen.getByLabelText('Nombre'), 'Beto');
  await userEvent.type(screen.getByLabelText('Usuario'), 'beto');
  await userEvent.type(screen.getByLabelText('Contraseña'), 'martillo-7{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un usuario con ese nombre');
});
