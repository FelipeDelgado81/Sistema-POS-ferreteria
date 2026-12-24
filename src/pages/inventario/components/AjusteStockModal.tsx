import { useState } from 'react';
import Modal from '@/components/shared/Modal';
import { useAjustarStock } from '@/hooks/queries/useProductosQuery';
import { formatearCantidad, pasoCantidad } from '@/lib/cantidades';
import { extractError } from '@/lib/errores';
import type { Producto } from '@/types';

interface AjusteStockModalProps {
  producto: Producto;
  onClose: () => void;
}

// Se monta al elegir un producto, así cada ajuste parte con el formulario limpio.
export default function AjusteStockModal({ producto, onClose }: AjusteStockModalProps) {
  // El stock que vio la persona al contar. Si cambia antes de guardar, el
  // servidor rechaza el ajuste para no pisar una venta.
  const [stockVisto] = useState(producto.stock);
  const [contado, setContado] = useState(producto.porContar ? '' : String(producto.stock));
  const [motivo, setMotivo] = useState('');
  const ajustar = useAjustarStock();

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    ajustar.mutate(
      { id: producto.id, payload: { stockVisto, stockContado: Number(contado), motivo: motivo.trim() } },
      { onSuccess: onClose },
    );
  };

  return (
    <Modal isOpen onClose={onClose} title="Ajustar stock">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-slate-600">
          <span className="font-medium text-slate-900">{producto.name}</span> · stock en el sistema: {formatearCantidad(stockVisto, producto.unidad)}
        </p>
        {producto.porContar && (
          <p className="rounded-lg border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm text-violet-900">
            Desde el {new Date(producto.porContar.desde).toLocaleDateString('es-CL')} se vendieron{' '}
            {formatearCantidad(producto.porContar.cantidad, producto.unidad)} que no figuraban en el stock. Cuenta lo que hay
            en el estante y escríbelo aquí.
          </p>
        )}
        <div>
          <label htmlFor="ajuste-contado" className="block text-sm font-medium text-slate-700 mb-1">
            Stock contado
          </label>
          <input
            id="ajuste-contado"
            required
            type="number"
            min="0"
            step={pasoCantidad(producto.unidad)}
            value={contado}
            onChange={(e) => setContado(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
          />
        </div>
        <div>
          <label htmlFor="ajuste-motivo" className="block text-sm font-medium text-slate-700 mb-1">
            Motivo
          </label>
          <input
            id="ajuste-motivo"
            required
            type="text"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej: conteo físico, producto dañado..."
            className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
          />
        </div>
        {ajustar.error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {extractError(ajustar.error)}
          </p>
        )}
        <div className="pt-2 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 font-medium transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={ajustar.isPending || !motivo.trim()}
            className="flex-1 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {ajustar.isPending ? 'Guardando...' : 'Guardar ajuste'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
