import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AvisoBoletas from '@/components/layout/AvisoBoletas';
import { SESION_KEY } from '@/lib/queryClient';
import { emitirDeNuevo, getBoletas, marcarNotaCredito } from '@/services/boletasService';

vi.mock('@/services/boletasService', () => ({ getBoletas: vi.fn(), marcarNotaCredito: vi.fn(), emitirDeNuevo: vi.fn() }));

const mostrar = (rol: 'admin' | 'seller' = 'admin') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(SESION_KEY, { id: 'u1', usuario: 'ana', nombre: 'Ana', rol });
  render(<QueryClientProvider client={qc}><AvisoBoletas /></QueryClientProvider>);
};

const nota = { id: 'b1', folio: 7, monto: 300 };

beforeEach(() => vi.clearAllMocks());

it('apagada no muestra nada', async () => {
  vi.mocked(getBoletas).mockResolvedValue({ activa: false, avisos: [], rechazadas: [], notas: [] });
  mostrar();
  await waitFor(() => expect(getBoletas).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('muestra cada aviso, también a un vendedor', async () => {
  vi.mocked(getBoletas).mockResolvedValue({ activa: true, avisos: ['Quedan 5 folios', 'Sin internet'], rechazadas: [], notas: [nota] });
  mostrar('seller');
  const aviso = await screen.findByRole('alert');
  expect(aviso).toHaveTextContent('Quedan 5 folios');
  expect(aviso).toHaveTextContent('Sin internet');
  expect(aviso).toHaveTextContent('La boleta N° 7 necesita una nota de crédito por $300');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('el administrador marca que ya hizo la nota de crédito', async () => {
  vi.mocked(getBoletas)
    .mockResolvedValueOnce({ activa: true, avisos: [], rechazadas: [], notas: [nota] })
    .mockResolvedValue({ activa: true, avisos: [], rechazadas: [], notas: [] });
  vi.mocked(marcarNotaCredito).mockResolvedValue(undefined);
  mostrar();
  await userEvent.click(await screen.findByRole('button', { name: 'Ya la hice' }));
  expect(marcarNotaCredito).toHaveBeenCalledWith(nota);
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

it('el administrador emite de nuevo una rechazada', async () => {
  vi.mocked(getBoletas)
    .mockResolvedValueOnce({ activa: true, avisos: [], rechazadas: [{ id: 'b2', folio: 9, motivo: 'Firma inválida' }], notas: [] })
    .mockResolvedValue({ activa: true, avisos: [], rechazadas: [], notas: [] });
  vi.mocked(emitirDeNuevo).mockResolvedValue(undefined);
  mostrar();
  expect(await screen.findByRole('alert')).toHaveTextContent('El SII rechazó la boleta N° 9: Firma inválida.');
  await userEvent.click(screen.getByRole('button', { name: 'Emitir de nuevo' }));
  expect(emitirDeNuevo).toHaveBeenCalledWith('b2');
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});
