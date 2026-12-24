import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AjusteStockModal from '@/pages/inventario/components/AjusteStockModal';
import ProductoModal from '@/pages/inventario/components/ProductoModal';
import { mockProductos } from '@/mock/productos';

vi.mock('@/services/productosService', () => ({ ajustarStock: vi.fn() }));
import { ajustarStock } from '@/services/productosService';

const producto = { ...mockProductos[0], id: 'p1', stock: 12 };

function abrir(cambios = {}) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AjusteStockModal producto={{ ...producto, ...cambios }} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

async function completar() {
  await userEvent.clear(screen.getByLabelText('Stock contado'));
  await userEvent.type(screen.getByLabelText('Stock contado'), '9');
  await userEvent.type(screen.getByLabelText('Motivo'), 'Conteo');
  await userEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }));
}

beforeEach(() => vi.resetAllMocks());

describe('AjusteStockModal', () => {
  it('envía el stock visto, el contado y el motivo, y se cierra', async () => {
    vi.mocked(ajustarStock).mockResolvedValue({ id: 'a1' });
    const onClose = abrir();
    await completar();
    expect(ajustarStock).toHaveBeenCalledWith('p1', { stockVisto: 12, stockContado: 9, motivo: 'Conteo' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('si se vendió sin stock, lo explica y pide contar', async () => {
    abrir({ stock: -2, porContar: { cantidad: 2, desde: '2026-12-23T15:00:00Z' } });
    expect(screen.getByText(/Desde el 23-12-2026 se vendieron 2 und que no figuraban/)).toBeInTheDocument();
    expect(screen.getByLabelText('Stock contado')).toHaveValue(null);
  });

  it('si falla, muestra el error y sigue abierto', async () => {
    vi.mocked(ajustarStock).mockRejectedValue(new Error('El stock cambió'));
    const onClose = abrir();
    await completar();
    expect(await screen.findByRole('alert')).toHaveTextContent('El stock cambió');
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ProductoModal', () => {
  const props = { isOpen: true, onClose: vi.fn(), formData: producto, setFormData: vi.fn(), onSave: vi.fn(), categories: [] };

  it('el stock se escribe al crear, pero no al editar', () => {
    const { rerender } = render(<ProductoModal {...props} currentProduct={null} />);
    expect(screen.getByLabelText('Stock Actual')).toBeEnabled();
    rerender(<ProductoModal {...props} currentProduct={producto} />);
    expect(screen.getByLabelText('Stock Actual')).toBeDisabled();
  });
});
