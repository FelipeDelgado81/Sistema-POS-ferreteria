import { useRef, useEffect, type RefObject, type Dispatch, type SetStateAction } from 'react';
import { Search, Filter, Edit, Trash, AlertTriangle, ClipboardCheck, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { UNIDADES, numeroCantidad } from '@/lib/cantidades';
import type { Producto } from '@/types';

function getRowClass(product: Producto, showOnlyLowStock: boolean): string {
  if (!showOnlyLowStock) return 'hover:bg-slate-50/80 transition-colors';
  if (product.stock <= 0)               return 'bg-rose-50 hover:bg-rose-100/70 transition-colors';
  if (product.stock <= product.minStock) return 'bg-amber-50 hover:bg-amber-100/70 transition-colors';
  return 'hover:bg-slate-50/80 transition-colors';
}

interface ProductosTableProps {
  productos: Producto[];
  searchTerm: string;
  setSearchTerm: (v: string) => void;
  selectedCategory: string;
  setSelectedCategory: (v: string) => void;
  availableCategories: string[];
  showOnlyLowStock: boolean;
  isCategoryMenuOpen: boolean;
  setIsCategoryMenuOpen: Dispatch<SetStateAction<boolean>>;
  categoryMenuRef: RefObject<HTMLDivElement | null>;
  onEdit: (p: Producto) => void;
  onDelete: (p: Producto) => void;
  onIngreso: (p: Producto) => void;
  onAjustar: (p: Producto) => void;
  soloLectura?: boolean;
}

export default function ProductosTable({
  productos, searchTerm, setSearchTerm,
  selectedCategory, setSelectedCategory, availableCategories,
  showOnlyLowStock, isCategoryMenuOpen, setIsCategoryMenuOpen, categoryMenuRef,
  onEdit, onDelete, onIngreso, onAjustar, soloLectura = false,
}: ProductosTableProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      {/* Barra superior */}
      <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-4 items-center justify-between bg-slate-50/50">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Escanear código de barras o buscar..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent transition-all"
          />
        </div>

        <div className="relative w-full sm:w-auto" ref={categoryMenuRef}>
          <button
            type="button"
            onClick={() => setIsCategoryMenuOpen((prev) => !prev)}
            className={cn(
              'flex w-full sm:w-auto items-center justify-center gap-2 px-4 py-2 bg-white border rounded-lg transition-colors font-medium text-sm',
              selectedCategory === 'Todas'
                ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                : 'border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100'
            )}
          >
            <Filter className="w-4 h-4" />
            {selectedCategory === 'Todas' ? 'Categorías' : selectedCategory}
          </button>

          {isCategoryMenuOpen && (
            <div className="absolute right-0 z-10 mt-2 w-full min-w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
              {availableCategories.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(category);
                    setIsCategoryMenuOpen(false);
                  }}
                  className={cn(
                    'w-full rounded-lg px-3 py-2 text-left text-sm transition-colors',
                    selectedCategory === category
                      ? 'bg-orange-50 text-orange-700'
                      : 'text-slate-700 hover:bg-slate-50'
                  )}
                >
                  {category}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Banner informativo cuando el filtro de alertas está activo — sin botón duplicado */}
      {showOnlyLowStock && (
        <div className="px-4 py-2.5 border-b border-slate-200 bg-amber-50/60 flex items-center gap-2 text-sm text-amber-800">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Mostrando solo productos con stock bajo.{' '}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-rose-200 border border-rose-300 inline-block" />
              Sin stock
            </span>
            {' · '}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-amber-200 border border-amber-300 inline-block" />
              Stock bajo
            </span>
          </span>
        </div>
      )}

      {/* Tabla */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-slate-800 font-semibold border-b border-slate-200">
            <tr>
              <th className="px-6 py-4">Producto</th>
              <th className="px-6 py-4">Código</th>
              <th className="px-6 py-4">Categoría</th>
              <th className="px-6 py-4">Costo sin IVA</th>
              <th className="px-6 py-4">P. Retail / Mayor</th>
              <th className="px-6 py-4">Stock</th>
              {!soloLectura && <th className="px-6 py-4 text-right">Acciones</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {productos.map((product) => (
              <tr key={product.id} className={getRowClass(product, showOnlyLowStock)}>
                <td className="px-6 py-4 font-medium text-slate-900">
                  <div className="flex items-center gap-2">
                    {product.stock <= 0 && (
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" aria-label="Sin stock" />
                    )}
                    {product.stock > 0 && product.stock <= product.minStock && (
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" aria-label="Stock bajo" />
                    )}
                    {product.name}
                    {product.porContar && (
                      <span
                        title="Se vendió sin figurar en el stock. Cuéntalo y usa «Ajustar stock»."
                        className="px-2 py-0.5 rounded-full text-xs font-medium bg-violet-100 text-violet-800 whitespace-nowrap"
                      >
                        Por contar
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-6 py-4 font-mono text-xs">{product.code}</td>
                <td className="px-6 py-4">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-800">
                    {product.category}
                  </span>
                </td>
                <td className="px-6 py-4">${Number(product.priceBuy).toLocaleString('es-CL')}</td>
                <td className="px-6 py-4">
                  <div className="flex flex-col">
                    <span>${Number(product.priceRetail).toLocaleString('es-CL')}</span>
                    <span className="text-xs text-slate-400">
                      May: ${Number(product.priceWholesale).toLocaleString('es-CL')}
                    </span>
                  </div>
                </td>
                <td className="px-6 py-4">
                  <span className={cn(
                    'font-semibold',
                    product.stock <= 0
                      ? 'text-rose-600'
                      : product.stock <= product.minStock
                        ? 'text-amber-600'
                        : 'text-emerald-600'
                  )}>
                    {numeroCantidad(product.stock)}
                  </span>
                  <span className="text-xs text-slate-400 ml-1">{UNIDADES[product.unidad].abreviatura} · mín {numeroCantidad(product.minStock)}</span>
                </td>
                {!soloLectura && (
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => onIngreso(product)}
                        className="p-1.5 text-slate-400 hover:text-emerald-600 rounded-md hover:bg-emerald-50 transition-colors"
                        title="Ingresar mercadería"
                      >
                        <Truck className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAjustar(product)}
                        className="p-1.5 text-slate-400 hover:text-amber-600 rounded-md hover:bg-amber-50 transition-colors"
                        title="Ajustar stock"
                      >
                        <ClipboardCheck className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(product)}
                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded-md hover:bg-blue-50 transition-colors"
                        title="Editar producto"
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(product)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors"
                        title="Eliminar producto"
                      >
                        <Trash className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {productos.length === 0 && (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center text-slate-500">
                  {showOnlyLowStock
                    ? 'No hay productos con stock bajo para este filtro.'
                    : 'No se encontraron productos con ese filtro.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}