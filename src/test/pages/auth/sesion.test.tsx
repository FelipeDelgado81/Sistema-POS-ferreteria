import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '@/App';
import { queryClient } from '@/lib/queryClient';
import api from '@/services/api';

const ana = { id: 'u1', usuario: 'ana', nombre: 'Ana', rol: 'admin' };
// Reemplaza solo la red: el cliente `api` y sus interceptores son los reales.
const red = vi.fn<(ruta: string) => [status: number, data: unknown]>();

function abrir(ruta: string) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[ruta]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  red.mockReset();
  api.defaults.adapter = async (config) => {
    const [status, data] = red(`${config.method} ${config.url}`);
    const response = { status, data, config, headers: new AxiosHeaders(), statusText: '' } as AxiosResponse;
    if (status >= 400) throw new AxiosError(`HTTP ${status}`, undefined, config, undefined, response);
    return response;
  };
});

describe('sesión', () => {
  it('sin sesión muestra el ingreso, vacío, y al entrar abre el sistema', async () => {
    let dentro = false;
    red.mockImplementation((ruta) => {
      if (ruta === 'post /sesion') dentro = true;
      if (ruta.endsWith('/sesion')) return dentro ? [200, ana] : [401, { error: 'Inicia sesión para continuar' }];
      return [200, []];
    });
    abrir('/proveedores');
    const usuario = await screen.findByLabelText('Usuario');
    const clave = screen.getByLabelText('Contraseña');
    expect(usuario).toHaveValue('');
    expect(clave).toHaveValue('');
    expect(screen.queryByText('Inicia sesión para continuar')).not.toBeInTheDocument();

    await userEvent.type(usuario, 'ana');
    await userEvent.type(clave, 'secreta-1{Enter}');
    expect(await screen.findByText('Ana')).toBeInTheDocument();
  });

  it('muestra el motivo si no se pudo entrar', async () => {
    red.mockImplementation((ruta) => [401, { error: ruta.startsWith('post') ? 'Usuario o contraseña incorrectos' : '' }]);
    abrir('/login');
    await userEvent.type(await screen.findByLabelText('Usuario'), 'ana');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'mala{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos');
  });

  it('si la sesión vence mientras se usa, vuelve al ingreso y borra los datos de quien estaba', async () => {
    red.mockImplementation((ruta) => (ruta === 'get /sesion' ? [200, ana] : [401, { error: 'Inicia sesión' }]));
    queryClient.setQueryData(['clientes'], [{ id: 'c1' }]);
    abrir('/proveedores');
    expect(await screen.findByLabelText('Usuario')).toBeInTheDocument();
    expect(queryClient.getQueryData(['clientes'])).toBeUndefined();
  });

  it('al salir borra los datos guardados en la pantalla', async () => {
    red.mockImplementation((ruta) => [200, ruta === 'get /sesion' ? ana : []]);
    abrir('/proveedores');
    await waitFor(() => expect(queryClient.getQueryData(['proveedores'])).toEqual([]));
    // Lo último que se guardó, como la contraseña de un usuario nuevo.
    await queryClient.getMutationCache().build(queryClient, { mutationFn: async () => null }).execute({ password: 'secreta-1' });
    await userEvent.click(screen.getByTitle('Cerrar sesión'));
    expect(await screen.findByLabelText('Usuario')).toBeInTheDocument();
    expect(red).toHaveBeenCalledWith('delete /sesion');
    expect(queryClient.getQueryData(['proveedores'])).toBeUndefined();
    expect(queryClient.getMutationCache().getAll()).toEqual([]);
  });

  it('un vendedor no ve ni abre Usuarios', async () => {
    red.mockImplementation((ruta) => [200, ruta === 'get /sesion' ? { ...ana, rol: 'seller' } : []]);
    abrir('/usuarios');
    expect(await screen.findByText('Carrito de Venta')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Usuarios' })).not.toBeInTheDocument();
  });

  it('el administrador entra directo al panel del dueño', async () => {
    red.mockImplementation((ruta) => [200, ruta === 'get /sesion' ? ana : null]);
    abrir('/dashboard');
    expect(await screen.findByRole('link', { name: 'Panel del dueño' })).toBeInTheDocument();
    expect(red).toHaveBeenCalledWith('get /panel');
    expect(red).not.toHaveBeenCalledWith('get /dashboard');
  });

  it('un vendedor no pide los datos del panel del dueño', async () => {
    red.mockImplementation((ruta) => [200, ruta === 'get /sesion' ? { ...ana, rol: 'seller' } : null]);
    abrir('/dashboard');
    expect(await screen.findByRole('link', { name: 'Dashboard' })).toBeInTheDocument();
    expect(red).toHaveBeenCalledWith('get /dashboard');
    expect(red).not.toHaveBeenCalledWith('get /panel');
  });
});
