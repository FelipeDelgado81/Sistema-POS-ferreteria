import { CheckCircle2 } from 'lucide-react';
import Modal from '@/components/shared/Modal';

interface TransferenciaModalProps {
  total: number;
  procesando: boolean;
  onClose: () => void;
  onConfirmar: () => void;
}

export default function TransferenciaModal({ total, procesando, onClose, onConfirmar }: TransferenciaModalProps) {
  return (
    <Modal isOpen onClose={onClose} title="Pago con transferencia">
      <div className="space-y-6">
        <div className="text-center">
          <p className="text-sm font-medium text-slate-500 mb-1">Total a Pagar</p>
          <p className="text-4xl font-bold text-slate-900">${total.toLocaleString('es-CL')}</p>
        </div>
        <p className="text-sm text-slate-600">
          Revisa en la cuenta del banco que la transferencia llegó por este monto antes de entregar los productos.
        </p>
        <div className="flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 px-4 bg-white border border-slate-300 text-slate-700 font-medium rounded-xl hover:bg-slate-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={onConfirmar}
            disabled={procesando}
            className="flex-1 py-3 px-4 bg-violet-600 hover:bg-violet-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-medium rounded-xl transition-colors flex justify-center items-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5" />
            {procesando ? 'Procesando...' : 'Ya llegó, confirmar venta'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
