import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import IngresoModal from '@/pages/inventario/components/IngresoModal';
import IngresosPanel from '@/pages/inventario/components/IngresosPanel';
import { mockProductos } from '@/mock/productos';
import type { Ingreso } from '@/types';

type ModalProps = ComponentProps<typeof IngresoModal>;

function modalProps(cambios: Partial<ModalProps> = {}): ModalProps {
  return {
    isOpen: true,
    onClose: vi.fn(),
    ingresoFormData: {
      proveedorId: 'prov-1',
      productId: mockProductos[0].id,
      quantity: 1,
      unitCost: 1000,
      invoiceNumber: '',
      date: '2026-05-20',
      notes: '',
    },
    setIngresoFormData: vi.fn(),
    productos: mockProductos,
    proveedores: [{ id: 'prov-1', razonSocial: 'Proveedor Uno' }],
    proveedoresEstado: 'success',
    handleIngresoProductChange: vi.fn(),
    handleSaveIngreso: vi.fn(),
    selectedIngresoProduct: mockProductos[0],
    projectedStock: 13,
    ingresoTotal: 1000,
    guardando: false,
    error: null,
    ...cambios,
  };
}

describe('IngresoModal', () => {
  it('lista los proveedores recibidos y envía el formulario', async () => {
    const props = modalProps({ handleSaveIngreso: vi.fn((e) => e.preventDefault()) });
    render(<IngresoModal {...props} />);
    expect(screen.getByRole('option', { name: 'Proveedor Uno' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Registrar Ingreso' }));
    expect(props.handleSaveIngreso).toHaveBeenCalledTimes(1);
  });

  it('indica que el costo es neto', () => {
    render(<IngresoModal {...modalProps()} />);
    expect(screen.getByText(/neto, sin IVA/i)).toBeInTheDocument();
  });

  it('bloquea el botón mientras guarda', () => {
    render(<IngresoModal {...modalProps({ guardando: true })} />);
    expect(screen.getByRole('button', { name: 'Guardando...' })).toBeDisabled();
  });

  it('muestra el error al guardar', () => {
    render(<IngresoModal {...modalProps({ error: 'Producto no encontrado' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Producto no encontrado');
  });

  it.each([
    ['success', /no hay proveedores/i],
    ['error', /no se pudieron cargar los proveedores/i],
  ] as const)('sin proveedores (%s) lo explica y no deja guardar', (proveedoresEstado, texto) => {
    render(<IngresoModal {...modalProps({ proveedores: [], proveedoresEstado })} />);
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar Ingreso' })).toBeDisabled();
  });
});

describe('IngresosPanel', () => {
  const ingreso: Ingreso = {
    id: 'c1',
    proveedorId: 'prov-1',
    proveedorNombre: 'Proveedor Uno',
    fecha: '2026-05-20',
    numeroDocumento: 'F-001',
    notas: '',
    total: 15200,
    items: [
      { productoId: 'a', productoNombre: 'Martillo', unidad: 'unidad', cantidad: 4, costoUnitario: 3500, total: 14000 },
      { productoId: 'b', productoNombre: 'Clavos', unidad: 'kilo', cantidad: 10, costoUnitario: 120, total: 1200 },
    ],
  };

  it('muestra los productos de un ingreso, cada uno en su unidad', () => {
    render(<IngresosPanel ingresos={[ingreso]} estado="success" onOpenIngreso={vi.fn()} />);
    expect(screen.getByText('Martillo, Clavos')).toBeInTheDocument();
    expect(screen.getByText('+4 und · +10 kg')).toBeInTheDocument();
    expect(screen.getByText(/Factura\/OC F-001/)).toBeInTheDocument();
  });

  it.each([
    ['success', /aún no hay ingresos/i],
    ['pending', /cargando ingresos/i],
    ['error', /no se pudieron cargar los ingresos/i],
  ] as const)('sin ingresos y estado %s muestra el mensaje correcto', (estado, texto) => {
    render(<IngresosPanel ingresos={[]} estado={estado} onOpenIngreso={vi.fn()} />);
    expect(screen.getByText(texto)).toBeInTheDocument();
  });
});
