import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ProductoModal from '@/pages/inventario/components/ProductoModal';

const abrir = (priceBuy: number, priceRetail: number) =>
  render(
    <ProductoModal
      isOpen
      onClose={vi.fn()}
      currentProduct={null}
      formData={{ code: '1', name: 'Martillo', category: 'H', priceBuy, priceRetail, priceWholesale: 0, stock: 0, minStock: 0 }}
      setFormData={vi.fn()}
      onSave={vi.fn()}
      categories={['H']}
    />,
  );

it('la ganancia del producto se calcula sin el IVA del precio de venta', () => {
  abrir(1000, 1990);
  expect(screen.getByText('$672')).toBeInTheDocument();
  expect(screen.getByText('Costo sin IVA ($)')).toBeInTheDocument();
});

it('muestra la pérdida si se vende bajo el costo', () => {
  abrir(1000, 1100);
  expect(screen.getByText('-$76')).toBeInTheDocument();
});
