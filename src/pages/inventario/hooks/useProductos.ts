import { useState } from 'react';
import { extractError } from '@/lib/errores';
import type { Producto, ProductoForm } from '@/types';
import {
  useProductosQuery,
  useCreateProducto,
  useUpdateProducto,
  useDeleteProducto,
} from '@/hooks/queries/useProductosQuery';

const DEFAULT_CATEGORIES = ['Herramientas', 'Construcción', 'Pintura', 'Eléctrico', 'Plomería'] as const;

const emptyForm: ProductoForm = {
  code: '',
  name: '',
  category: DEFAULT_CATEGORIES[0],
  priceBuy: 0,
  priceRetail: 0,
  priceWholesale: 0,
  unidad: 'unidad',
  stock: 0,
  minStock: 0,
};

export function useProductos() {
  const { data: productos = [], isLoading: loading, error: queryError } = useProductosQuery();
  const createMutation = useCreateProducto();
  const updateMutation = useUpdateProducto();
  const deleteMutation = useDeleteProducto();

  const [error, setError]                     = useState<string | null>(null);
  const [formData, setFormData]               = useState<ProductoForm>(emptyForm);
  const [currentProduct, setCurrentProduct]   = useState<Producto | null>(null);
  const [isModalOpen, setIsModalOpen]         = useState(false);
  const [isConfirmOpen, setIsConfirmOpen]     = useState(false);
  const [productToDelete, setProductToDelete] = useState<Producto | null>(null);

  const handleOpenModal = (product: Producto | null = null) => {
    setError(null);
    setCurrentProduct(product);
    setFormData(product ?? emptyForm);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setError(null);
    setIsModalOpen(false);
  };

  const handleSave = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setError(null);
    try {
      if (currentProduct) {
        await updateMutation.mutateAsync({ id: currentProduct.id, payload: formData });
      } else {
        await createMutation.mutateAsync(formData);
      }
      setIsModalOpen(false);
    } catch (err) {
      setError(extractError(err));
    }
  };

  const handleDeleteClick = (product: Producto) => {
    setError(null);
    setProductToDelete(product);
    setIsConfirmOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!productToDelete) return;
    try {
      await deleteMutation.mutateAsync(productToDelete.id);
      setProductToDelete(null);
    } catch (err) {
      setError(extractError(err));
    }
    setIsConfirmOpen(false);
  };

  return {
    productos,
    loading,
    error: error ?? (queryError ? extractError(queryError) : null),
    formData,
    setFormData,
    currentProduct,
    isModalOpen,
    handleCloseModal,
    isConfirmOpen,
    setIsConfirmOpen,
    productToDelete,

    handleOpenModal,
    handleSave,
    handleDeleteClick,
    handleConfirmDelete,

    DEFAULT_CATEGORIES,
  };
}
