import Modal from '@/components/shared/Modal';
import { UNIDADES, pasoCantidad } from '@/lib/cantidades';
import { sinIva } from '@/lib/montos';
import type { Producto, ProductoForm, Unidad } from '@/types';

const formatCurrency = (v: number) => `$${Number(v || 0).toLocaleString('es-CL')}`;

interface ProductoModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentProduct: Producto | null;
  formData: ProductoForm;
  setFormData: (data: ProductoForm) => void;
  onSave: (e: { preventDefault(): void }) => void;
  categories: readonly string[];
  error?: string | null;
}

export default function ProductoModal({
  isOpen,
  onClose,
  currentProduct,
  formData,
  setFormData,
  onSave,
  categories,
  error,
}: ProductoModalProps) {
  const ganancia = sinIva(formData.priceRetail) - formData.priceBuy;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={currentProduct ? 'Editar Producto' : 'Nuevo Producto'}
    >
      <form onSubmit={onSave} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1">Nombre</label>
            <input
              required
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Código de barras</label>
            <input
              required
              type="text"
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Categoría</label>
            <select
              value={formData.category}
              onChange={(e) => setFormData({ ...formData, category: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            >
              {categories.map((cat) => (
                <option key={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Costo sin IVA ($)</label>
            <input
              required
              type="number"
              min="0"
              value={formData.priceBuy}
              onChange={(e) => setFormData({ ...formData, priceBuy: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Ganancia, sin IVA</label>
            <div
              className={`px-3 py-2 border border-slate-200 bg-slate-50 rounded-lg font-medium ${ganancia < 0 ? 'text-rose-600' : 'text-slate-600'}`}
            >
              {ganancia < 0 && '-'}
              {formatCurrency(Math.abs(ganancia))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Precio de venta, con IVA ($)</label>
            <input
              required
              type="number"
              min="0"
              value={formData.priceRetail}
              onChange={(e) => setFormData({ ...formData, priceRetail: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Precio mayorista, con IVA ($)</label>
            <input
              required
              type="number"
              min="0"
              value={formData.priceWholesale}
              onChange={(e) => setFormData({ ...formData, priceWholesale: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            />
          </div>

          <div className="col-span-2">
            <label htmlFor="producto-unidad" className="block text-sm font-medium text-slate-700 mb-1">Se vende por</label>
            <select
              id="producto-unidad"
              value={formData.unidad}
              onChange={(e) => setFormData({ ...formData, unidad: e.target.value as Unidad })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            >
              {Object.entries(UNIDADES).map(([valor, { nombre }]) => (
                <option key={valor} value={valor}>{nombre}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              Por metro, kilo o litro se puede vender con decimales, y el precio es por cada uno.
            </p>
          </div>

          <div>
            <label htmlFor="producto-stock" className="block text-sm font-medium text-slate-700 mb-1">Stock Actual</label>
            <input
              id="producto-stock"
              required
              disabled={currentProduct !== null}
              type="number"
              min="0"
              step={pasoCantidad(formData.unidad)}
              value={formData.stock}
              onChange={(e) => setFormData({ ...formData, stock: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
            {currentProduct && (
              <p className="mt-1 text-xs text-slate-500">Para corregirlo usa «Ajustar stock» en la tabla.</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Stock Mínimo</label>
            <input
              required
              type="number"
              min="0"
              step={pasoCantidad(formData.unidad)}
              value={formData.minStock}
              onChange={(e) => setFormData({ ...formData, minStock: Number(e.target.value) })}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {error}
          </p>
        )}

        <div className="pt-4 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 font-medium transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="flex-1 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-lg font-medium transition-colors"
          >
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}