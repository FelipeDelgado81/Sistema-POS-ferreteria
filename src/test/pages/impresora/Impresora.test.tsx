import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ImpresoraPage from '@/pages/impresora/Impresora';
import type { Impresora } from '@/types';

vi.mock('@/services/impresoraService', () => ({
  getImpresora: vi.fn(), getImpresorasDisponibles: vi.fn(), guardarImpresora: vi.fn(), getVistaPrevia: vi.fn(), imprimirPrueba: vi.fn(),
}));
import {
  getImpresora, getImpresorasDisponibles, getVistaPrevia, guardarImpresora, imprimirPrueba,
} from '@/services/impresoraService';

const apagada: Impresora = {
  nombre: null, ancho: 48, alVender: true, cajon: true, sinTildes: false, encabezado: 'Ferretería Inventada', pie: 'Gracias',
};
const abrir = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ImpresoraPage />
    </QueryClientProvider>,
  );
  await screen.findByLabelText('Impresora');
};
const probar = () => screen.getByRole('button', { name: 'Imprimir una prueba' });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getImpresora).mockResolvedValue(apagada);
  vi.mocked(getImpresorasDisponibles).mockResolvedValue(['Ticket', 'PDF']);
  vi.mocked(guardarImpresora).mockImplementation(async (i) => i);
  vi.mocked(getVistaPrevia).mockImplementation(async (i) => [{ texto: i.encabezado, grande: true, centro: true }]);
});

it('elige la impresora, la guarda y recién entonces deja probarla', async () => {
  await abrir();
  expect(screen.getByLabelText('Impresora')).toHaveValue('');
  expect(probar()).toBeDisabled();
  await screen.findByRole('option', { name: 'Ticket' });
  await userEvent.selectOptions(screen.getByLabelText('Impresora'), 'Ticket');
  await userEvent.click(screen.getByLabelText('58 mm'));
  expect(probar()).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  expect(vi.mocked(guardarImpresora).mock.calls[0][0]).toEqual({ ...apagada, nombre: 'Ticket', ancho: 32 });
  await waitFor(() => expect(probar()).toBeEnabled());
  await userEvent.click(probar());
  expect(imprimirPrueba).toHaveBeenCalled();
});

it('la vista previa cambia mientras se escribe', async () => {
  await abrir();
  await userEvent.type(screen.getByLabelText('Nombre y datos de la ferretería'), ' SpA');
  expect(await screen.findByText('Ferretería Inventada SpA', { selector: 'pre' })).toBeInTheDocument();
  expect(guardarImpresora).not.toHaveBeenCalled();
});

it('si la prueba falla, dice por qué', async () => {
  vi.mocked(getImpresora).mockResolvedValue({ ...apagada, nombre: 'Ticket' });
  vi.mocked(imprimirPrueba).mockRejectedValue(new Error('La impresora no tiene papel'));
  await abrir();
  await userEvent.click(probar());
  expect(await screen.findByRole('alert')).toHaveTextContent('La impresora no tiene papel');
});

it('conserva la elegida aunque Windows ya no la muestre', async () => {
  vi.mocked(getImpresora).mockResolvedValue({ ...apagada, nombre: 'Antigua' });
  await abrir();
  expect(screen.getByLabelText('Impresora')).toHaveValue('Antigua');
});

it('si no se pueden leer las impresoras, lo dice', async () => {
  vi.mocked(getImpresorasDisponibles).mockRejectedValue(new Error('La impresora de tickets solo funciona en Windows'));
  await abrir();
  expect(await screen.findByRole('alert')).toHaveTextContent('solo funciona en Windows');
});
