import { useState } from 'react';
import { isAxiosError } from 'axios';
import { useCreateIngreso, useIngresosQuery } from '@/hooks/queries/useIngresosQuery';
import { useProveedoresQuery } from '@/hooks/queries/useProveedoresQuery';
import type { Producto, IngresoForm } from '@/types';

const getCurrentDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

function buildIngresoForm(productos: Producto[], productId: string | null = null): IngresoForm {
  const product = productos.find((p) => p.id === productId) ?? productos[0];

  return {
    proveedorId:   product?.proveedorId ?? '',
    productId:     product?.id ?? '',
    quantity:      1,
    unitCost:      product?.priceBuy ?? 0,
    invoiceNumber: '',
    date:          getCurrentDate(),
    notes:         '',
  };
}

function extractError(err: unknown): string {
  if (isAxiosError(err)) {
    if (!err.response) {
      return 'No hubo respuesta del servidor. Revisa los últimos ingresos antes de reintentar, para no registrarlo dos veces.';
    }
    return err.response.data?.error ?? err.message;
  }
  return err instanceof Error ? err.message : 'Error desconocido';
}

export function useIngreso(productos: Producto[]) {
  const { data: ingresos = [], status: ingresosEstado } = useIngresosQuery();
  const { data: proveedores = [], status: proveedoresEstado } = useProveedoresQuery();
  const createMutation = useCreateIngreso();

  const [isIngresoModalOpen, setIsIngresoModalOpen] = useState(false);
  const [ingresoError, setIngresoError]             = useState<string | null>(null);
  const [ingresoFormData, setIngresoFormData]       = useState<IngresoForm>(() =>
    buildIngresoForm(productos)
  );

  const selectedIngresoProduct = productos.find((p) => p.id === ingresoFormData.productId);
  const ingresoQuantity = Number(ingresoFormData.quantity) || 0;
  const ingresoUnitCost = Number(ingresoFormData.unitCost) || 0;
  const projectedStock  = (selectedIngresoProduct?.stock ?? 0) + ingresoQuantity;
  const ingresoTotal    = ingresoQuantity * ingresoUnitCost;

  const handleOpenIngresoModal = (product: Producto | null = null) => {
    setIngresoFormData(buildIngresoForm(productos, product?.id ?? null));
    setIngresoError(null);
    setIsIngresoModalOpen(true);
  };

  const handleIngresoProductChange = (productId: string) => {
    const next = productos.find((p) => p.id === productId);
    setIngresoFormData((prev) => ({
      ...prev,
      productId,
      unitCost: next?.priceBuy ?? 0,
    }));
  };

  const handleSaveIngreso = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (createMutation.isPending) return;
    if (!selectedIngresoProduct || !ingresoFormData.proveedorId || ingresoQuantity <= 0) return;

    setIngresoError(null);
    try {
      await createMutation.mutateAsync({
        proveedorId:     ingresoFormData.proveedorId,
        fecha:           ingresoFormData.date,
        numeroDocumento: ingresoFormData.invoiceNumber.trim(),
        notas:           ingresoFormData.notes.trim(),
        items: [
          {
            productoId:    selectedIngresoProduct.id,
            cantidad:      ingresoQuantity,
            costoUnitario: ingresoUnitCost,
          },
        ],
      });
      setIsIngresoModalOpen(false);
    } catch (err) {
      setIngresoError(extractError(err));
    }
  };

  return {
    ingresos,
    ingresosEstado,
    proveedores,
    proveedoresEstado,

    ingresoFormData,
    setIngresoFormData,
    isIngresoModalOpen,
    setIsIngresoModalOpen,

    selectedIngresoProduct,
    projectedStock,
    ingresoTotal,
    guardandoIngreso: createMutation.isPending,
    ingresoError,

    handleOpenIngresoModal,
    handleIngresoProductChange,
    handleSaveIngreso,
  };
}
