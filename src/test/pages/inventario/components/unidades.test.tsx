import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProductoModal from '@/pages/inventario/components/ProductoModal';
import { mockProductos } from '@/mock/productos';

const cable = { ...mockProductos[0], unidad: 'metro' as const, stock: 2.5 };

it('se elige cómo se vende el producto', async () => {
  const setFormData = vi.fn();
  render(
    <ProductoModal
      isOpen
      onClose={vi.fn()}
      currentProduct={null}
      formData={cable}
      setFormData={setFormData}
      onSave={vi.fn()}
      categories={[]}
    />,
  );
  expect(screen.getByLabelText('Se vende por')).toHaveValue('metro');
  expect(screen.getByLabelText('Stock Actual')).toBeValid();
  await userEvent.selectOptions(screen.getByLabelText('Se vende por'), 'Kilo');
  expect(setFormData).toHaveBeenCalledWith({ ...cable, unidad: 'kilo' });
});
