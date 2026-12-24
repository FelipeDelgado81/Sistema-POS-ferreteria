import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AvisoRespaldo from '@/components/layout/AvisoRespaldo';
import { SESION_KEY } from '@/lib/queryClient';
import { getAvisoRespaldo } from '@/services/respaldoService';

vi.mock('@/services/respaldoService', () => ({ getAvisoRespaldo: vi.fn() }));

const mostrar = (rol: 'admin' | 'seller') => {
  const qc = new QueryClient();
  qc.setQueryData(SESION_KEY, { id: 'u1', usuario: 'ana', nombre: 'Ana', rol });
  render(<QueryClientProvider client={qc}><AvisoRespaldo /></QueryClientProvider>);
};

it('muestra el aviso al administrador', async () => {
  vi.mocked(getAvisoRespaldo).mockResolvedValue('Los datos no se respaldan');
  mostrar('admin');
  expect(await screen.findByRole('alert')).toHaveTextContent('Los datos no se respaldan');
});

it('no muestra nada si está todo al día', async () => {
  vi.mocked(getAvisoRespaldo).mockResolvedValue(null);
  mostrar('admin');
  await waitFor(() => expect(getAvisoRespaldo).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('no consulta los respaldos si es un vendedor', () => {
  vi.mocked(getAvisoRespaldo).mockClear();
  mostrar('seller');
  expect(getAvisoRespaldo).not.toHaveBeenCalled();
});
