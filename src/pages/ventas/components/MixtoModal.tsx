import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import Modal from '@/components/shared/Modal';
import { clp, leerPesos, redondearEfectivo } from '@/lib/montos';
import Vuelto from './Vuelto';

interface MixtoModalProps {
  total: number;
  procesando: boolean;
  onClose: () => void;
  onConfirmar: (montoTarjeta: number, montoRecibido: number | undefined) => void;
}

const CAMPO =
  'w-full px-3 py-3 text-xl font-bold border-2 border-slate-300 rounded-xl focus:outline-none focus:border-orange-500';

const texto = (monto: number) => (monto > 0 ? monto.toLocaleString('es-CL') : '');

export default function MixtoModal({ total, procesando, onClose, onConfirmar }: MixtoModalProps) {
  const [tarjeta, setTarjeta] = useState('');
  const [efectivo, setEfectivo] = useState('');
  const [recibido, setRecibido] = useState('');

  const montoTarjeta = leerPesos(tarjeta);
  const aPagar = redondearEfectivo(total - montoTarjeta);
  // En efectivo se escribe de a $10: si no calza con lo que falta, no se puede cobrar.
  const partesValidas = montoTarjeta > 0 && aPagar > 0 && leerPesos(efectivo) === aPagar;
  const montoRecibido = leerPesos(recibido);
  const alcanza = recibido.trim() === '' || montoRecibido >= aPagar;
  const escribio = tarjeta.trim() !== '' || efectivo.trim() !== '';

  const cambiarTarjeta = (valor: string) => {
    setTarjeta(valor);
    const monto = leerPesos(valor);
    setEfectivo(monto > 0 ? texto(redondearEfectivo(total - monto)) : '');
  };
  const cambiarEfectivo = (valor: string) => {
    setEfectivo(valor);
    const monto = leerPesos(valor);
    setTarjeta(monto > 0 ? texto(total - monto) : '');
  };

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (partesValidas && alcanza) onConfirmar(montoTarjeta, montoRecibido > 0 ? montoRecibido : undefined);
  };

  return (
    <Modal isOpen onClose={onClose} title="Una parte en efectivo y otra con tarjeta">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="text-center">
          <p className="text-sm font-medium text-slate-500 mb-1">Total de la venta</p>
          <p className="text-4xl font-bold text-slate-900">{clp(total)}</p>
        </div>

        <div>
          <p className="text-sm text-slate-600 mb-2">Escribe una de las dos partes y la otra se calcula sola.</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="mixto-tarjeta" className="block text-sm font-medium text-slate-700 mb-1">Con tarjeta</label>
              <input
                id="mixto-tarjeta"
                autoFocus
                type="text"
                inputMode="numeric"
                value={tarjeta}
                onChange={(e) => cambiarTarjeta(e.target.value)}
                className={CAMPO}
              />
            </div>
            <div>
              <label htmlFor="mixto-efectivo" className="block text-sm font-medium text-slate-700 mb-1">En efectivo</label>
              <input
                id="mixto-efectivo"
                type="text"
                inputMode="numeric"
                value={efectivo}
                onChange={(e) => cambiarEfectivo(e.target.value)}
                className={CAMPO}
              />
            </div>
          </div>
          {escribio && !partesValidas && (
            <p className="mt-2 text-sm text-rose-600">
              Las dos partes tienen que ser menores que el total, en pesos enteros, y el efectivo terminar en 0.
            </p>
          )}
          {partesValidas && montoTarjeta + aPagar !== total && (
            <p className="mt-2 text-sm text-slate-500">
              El efectivo se redondeó desde {clp(total - montoTarjeta)}. Lo de la tarjeta se cobra exacto.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="mixto-recibido" className="block text-sm font-medium text-slate-700 mb-1">
            Efectivo recibido (opcional)
          </label>
          <input
            id="mixto-recibido"
            type="text"
            inputMode="numeric"
            value={recibido}
            onChange={(e) => setRecibido(e.target.value)}
            className={CAMPO}
          />
        </div>
        {partesValidas && recibido.trim() !== '' && <Vuelto recibido={montoRecibido} aPagar={aPagar} />}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 px-4 bg-white border border-slate-300 text-slate-700 font-medium rounded-xl hover:bg-slate-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!partesValidas || !alcanza || procesando}
            className="flex-1 py-3 px-4 bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-medium rounded-xl transition-colors flex justify-center items-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5" />
            {procesando ? 'Procesando...' : 'Confirmar venta'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
