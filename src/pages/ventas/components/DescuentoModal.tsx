import { useState } from 'react';
import Modal from '@/components/shared/Modal';
import { leerDecimal } from '@/lib/cantidades';
import { montoDescuento } from '@/lib/montos';
import type { Descuento } from '@/types';

const clp = (n: number) => `$${n.toLocaleString('es-CL')}`;

// Pesos enteros, con o sin punto de miles. Si no se entiende, 0.
const leerPesos = (texto: string) =>
  /^(\d+|\d{1,3}(\.\d{3})+)$/.test(texto.trim()) ? Number(texto.replaceAll('.', '')) : 0;

function leerDescuento(tipo: Descuento['tipo'], texto: string, subtotal: number): number {
  if (tipo === 'fixed') {
    const pesos = leerPesos(texto);
    return pesos <= subtotal ? pesos : 0;
  }
  const porcentaje = leerDecimal(texto);
  // La base guarda el porcentaje con 2 decimales.
  return porcentaje <= 100 && Math.round(porcentaje * 100) / 100 === porcentaje ? porcentaje : 0;
}

interface DescuentoModalProps {
  subtotal: number;
  actual: Descuento;
  onClose: () => void;
  onAplicar: (descuento: Descuento) => void;
}

export default function DescuentoModal({ subtotal, actual, onClose, onAplicar }: DescuentoModalProps) {
  const [tipo, setTipo] = useState<'percent' | 'fixed'>(actual.tipo === 'fixed' ? 'fixed' : 'percent');
  const [texto, setTexto] = useState(actual.valor > 0 ? actual.valor.toLocaleString('es-CL') : '');
  const valor = leerDescuento(tipo, texto, subtotal);
  const monto = montoDescuento(subtotal, tipo, valor);

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (valor > 0) onAplicar({ tipo, valor });
  };

  return (
    <Modal isOpen onClose={onClose} title="Descuento a la venta">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex gap-6 text-sm text-slate-700">
          {([['percent', 'Porcentaje (%)'], ['fixed', 'Monto en pesos ($)']] as const).map(([opcion, nombre]) => (
            <label key={opcion} className="flex items-center gap-2">
              <input type="radio" name="descuento-tipo" checked={tipo === opcion} onChange={() => setTipo(opcion)} />
              {nombre}
            </label>
          ))}
        </div>
        <div>
          <label htmlFor="descuento-valor" className="block text-sm font-medium text-slate-700 mb-1">Descuento</label>
          <input
            id="descuento-valor"
            autoFocus
            type="text"
            inputMode="decimal"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={tipo === 'percent' ? 'Ej: 10' : 'Ej: 1.500'}
            className="w-full px-3 py-3 text-xl font-bold border-2 border-slate-300 rounded-xl focus:outline-none focus:border-orange-500"
          />
          {texto.trim() !== '' && valor === 0 && (
            <p className="mt-1 text-sm text-rose-600">
              {tipo === 'percent'
                ? 'Escribe un porcentaje mayor que 0 y hasta 100, con máximo 2 decimales.'
                : `Escribe pesos enteros, hasta ${clp(subtotal)}.`}
            </p>
          )}
        </div>
        <div className="flex justify-between bg-slate-50 border border-slate-200 rounded-xl p-4">
          <span className="font-medium text-slate-600">Total con descuento</span>
          <span className="text-xl font-bold text-orange-600">{clp(subtotal - monto)}</span>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => (actual.valor > 0 ? onAplicar({ tipo: 'none', valor: 0 }) : onClose())}
            className="flex-1 py-3 px-4 bg-white border border-slate-300 text-slate-700 font-medium rounded-xl hover:bg-slate-50 transition-colors"
          >
            {actual.valor > 0 ? 'Quitar' : 'Cancelar'}
          </button>
          <button
            type="submit"
            disabled={valor === 0}
            className="flex-1 py-3 px-4 bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-medium rounded-xl transition-colors"
          >
            Aplicar
          </button>
        </div>
      </form>
    </Modal>
  );
}
