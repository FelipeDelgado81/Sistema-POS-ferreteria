import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Sidebar from '@/components/layout/Sidebar';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ esAdmin: true, user: { nombre: 'Ana' }, logout: vi.fn() }) }));

it('el menú y la barra solo ofrecen lo que funciona', () => {
  render(<MemoryRouter><Sidebar /><Navbar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Punto de Venta' })).toBeInTheDocument();
  expect(screen.getAllByRole('button').map((b) => b.title)).toEqual(['Cerrar sesión']);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});
