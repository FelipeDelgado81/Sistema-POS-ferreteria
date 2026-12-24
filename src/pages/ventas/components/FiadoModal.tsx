import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import Modal from '@/components/shared/Modal';
import { clp } from '@/lib/montos';
import type { Cliente } from '@/types';
import ElegirCliente from './ElegirCliente';
import { PRINCIPAL, SECUNDARIO } from './estilos';

interface FiadoModalProps {
  total: number;
  procesando: boolean;
  onClose: () => void;
  onConfirmar: (cliente: Cliente) => void;
}

export default function FiadoModal({ total, procesando, onClose, onConfirmar }: FiadoModalProps) {
  const [cliente, setCliente] = useState<Cliente | null>(null);

  return (
    <Modal isOpen onClose={onClose} title="Venta fiada">
      {cliente ? (
        <div className="space-y-6">
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2 text-sm text-slate-600">
            <p className="text-lg font-semibold text-slate-900">{cliente.razonSocial}</p>
            <div className="flex justify-between">
              <span>Debe hoy</span>
              <span>{clp(cliente.deuda)}</span>
            </div>
            <div className="flex justify-between">
              <span>Esta venta</span>
              <span>{clp(total)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-bold text-slate-900">
              <span>Quedará debiendo</span>
              <span className="text-amber-700">{clp(cliente.deuda + total)}</span>
            </div>
          </div>
          <div className="flex gap-3">
            <button onClick={() => setCliente(null)} className={SECUNDARIO}>
              Cambiar cliente
            </button>
            <button onClick={() => onConfirmar(cliente)} disabled={procesando} className={PRINCIPAL}>
              <CheckCircle2 className="w-5 h-5" />
              {procesando ? 'Procesando...' : 'Confirmar fiado'}
            </button>
          </div>
        </div>
      ) : (
        <ElegirCliente onElegir={setCliente} />
      )}
    </Modal>
  );
}
