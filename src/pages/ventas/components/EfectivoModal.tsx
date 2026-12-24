import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import Modal from '@/components/shared/Modal';
import { clp, redondearEfectivo } from '@/lib/montos';
import Vuelto from './Vuelto';

interface EfectivoModalProps {
  total: number;
  procesando: boolean;
  onClose: () => void;
  onConfirmar: (montoRecibido: number) => void;
}

export default function EfectivoModal({ total, procesando, onClose, onConfirmar }: EfectivoModalProps) {
  const [texto, setTexto] = useState('');
  const aPagar = redondearEfectivo(total);
  const recibido = Number(texto) || 0;

  return (
    <Modal isOpen onClose={onClose} title="Pago en efectivo">
      <div className="space-y-6">
        <div className="text-center">
          <p className="text-sm font-medium text-slate-500 mb-1">Total a pagar</p>
          <p className="text-4xl font-bold text-slate-900">{clp(aPagar)}</p>
          {aPagar !== total && (
            <p className="text-sm text-slate-500 mt-1">Redondeado desde {clp(total)}, porque se paga en efectivo</p>
          )}
        </div>

        <div>
          <label htmlFor="monto-recibido" className="block text-sm font-medium text-slate-700 mb-2">Monto recibido</label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold text-xl">$</span>
            <input
              id="monto-recibido"
              autoFocus
              type="number"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              className="w-full pl-8 pr-4 py-3 text-2xl font-bold border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/20 transition-all"
              placeholder="0"
            />
          </div>
        </div>

        <Vuelto recibido={recibido} aPagar={aPagar} />

        <div className="flex gap-3 pt-2">
          <button
            onClick={onClose}
            className="flex-1 py-3 px-4 bg-white border border-slate-300 text-slate-700 font-medium rounded-xl hover:bg-slate-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={() => onConfirmar(recibido)}
            disabled={recibido < aPagar || procesando}
            className="flex-1 py-3 px-4 bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-300 disabled:text-slate-500 text-white font-medium rounded-xl transition-colors flex justify-center items-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5" />
            {procesando ? 'Procesando...' : 'Confirmar venta'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
