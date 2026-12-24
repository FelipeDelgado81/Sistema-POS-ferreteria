import { useState } from 'react';
import { CheckCircle2, UserSearch } from 'lucide-react';
import Modal from '@/components/shared/Modal';
import { useCrearCotizacion } from '@/hooks/queries/useCotizacionesQuery';
import { extractError } from '@/lib/errores';
import { clp } from '@/lib/montos';
import BotonesPapel from '@/pages/cotizaciones/components/BotonesPapel';
import type { Cliente, CreateCotizacionPayload } from '@/types';
import ElegirCliente from './ElegirCliente';
import { CAMPO, PRINCIPAL, SECUNDARIO } from './estilos';

const DIAS_VALIDEZ = 15;
// El mismo límite que en server/routes/cotizaciones.ts.
const DIAS_MAXIMOS = 90;

function enDias(dias: number): string {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() + dias);
  return fecha.toLocaleDateString('en-CA');
}

interface CotizacionModalProps {
  carrito: Omit<CreateCotizacionPayload, 'clienteId' | 'vence'>;
  onClose: () => void;
  onGuardada: () => void;
}

export default function CotizacionModal({ carrito, onClose, onGuardada }: CotizacionModalProps) {
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const [vence, setVence] = useState(() => enDias(DIAS_VALIDEZ));
  const crear = useCrearCotizacion();

  const guardar = (e: { preventDefault(): void }) => {
    e.preventDefault();
    crear.mutate({ ...carrito, clienteId: cliente?.id, vence }, { onSuccess: onGuardada });
  };

  if (crear.data) {
    return (
      <Modal isOpen onClose={onClose} title="Cotización">
        <div className="space-y-6">
          <div className="text-center space-y-1">
            <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-600" />
            <p className="text-lg font-semibold text-slate-900">Cotización N° {crear.data.numero} guardada</p>
            <p className="text-sm text-slate-500">Queda en la pantalla Cotizaciones para encontrarla después.</p>
          </div>
          <BotonesPapel cotizacion={crear.data} />
          <button onClick={onClose} className={`w-full ${PRINCIPAL}`}>Listo</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal isOpen onClose={onClose} title="Guardar cotización">
      {eligiendo ? (
        <ElegirCliente
          onElegir={(elegido) => {
            setCliente(elegido);
            setEligiendo(false);
          }}
        />
      ) : (
        <form onSubmit={guardar} className="space-y-5">
          <div className="flex justify-between bg-slate-50 p-4 rounded-xl border border-slate-200 font-bold text-slate-900">
            <span>Total</span>
            <span>{clp(carrito.totalEsperado)}</span>
          </div>
          <div>
            <p className="block text-sm font-medium text-slate-700 mb-1">Cliente (opcional)</p>
            <div className="flex items-center justify-between gap-3">
              <span className={cliente ? 'font-medium text-slate-800' : 'text-slate-500'}>
                {cliente?.razonSocial ?? 'Sin cliente'}
              </span>
              <button
                type="button"
                onClick={() => (cliente ? setCliente(null) : setEligiendo(true))}
                className="flex items-center gap-2 py-2 px-3 border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors"
              >
                {!cliente && <UserSearch className="w-4 h-4" />}
                {cliente ? 'Quitar' : 'Elegir cliente'}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="cotizacion-vence" className="block text-sm font-medium text-slate-700 mb-1">
              Los precios valen hasta
            </label>
            <input
              id="cotizacion-vence"
              type="date"
              required
              min={enDias(0)}
              max={enDias(DIAS_MAXIMOS)}
              value={vence}
              onChange={(e) => setVence(e.target.value)}
              className={CAMPO}
            />
          </div>
          <p className="text-sm text-slate-500">No descuenta stock ni entra a la caja. No es una boleta.</p>
          {crear.error && (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
              {extractError(crear.error)}
            </p>
          )}
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className={SECUNDARIO}>Volver</button>
            <button type="submit" disabled={crear.isPending} className={PRINCIPAL}>
              {crear.isPending ? 'Guardando...' : 'Guardar cotización'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
