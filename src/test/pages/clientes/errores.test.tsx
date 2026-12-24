import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Clientes from '@/pages/clientes/Clientes';
import { createCliente } from '@/services/clientesService';

vi.mock('@/services/clientesService', () => ({
  getClientes: vi.fn().mockResolvedValue([]),
  createCliente: vi.fn(),
}));

it('al crear un cliente muestra el motivo del rechazo y deja la ventana abierta', async () => {
  const response = { status: 400, data: { error: 'Ya existe un cliente con ese RUT' } } as AxiosResponse;
  vi.mocked(createCliente).mockRejectedValue(
    new AxiosError('Request failed with status code 400', undefined, undefined, undefined, response),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Clientes />
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Nuevo Cliente' }));
  await userEvent.type(screen.getAllByRole('textbox')[1], 'Eva{Enter}');
  expect(await screen.findByText('Ya existe un cliente con ese RUT')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Guardar Cliente' })).toBeInTheDocument();
});
