import { useState } from 'react';
import { Loader2, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import { clp } from '@/lib/montos';
import type { AbonoFiado, Cliente } from '@/types';
import { useAuth } from '@/hooks/useAuth';
import { useCorregirAbono, useFiadosClienteQuery, useRegistrarAbono } from '@/hooks/queries/useFiadosQuery';
import { extractError } from '@/lib/errores';
import Modal from '@/components/shared/Modal';
import AbonoForm from './AbonoForm';
import CorregirAbono from './CorregirAbono';

interface Props {
  cliente: Cliente;
  onClose: () => void;
}

// `abonando` vale esto cuando el pago es para toda la deuda.
const TODO = 'todo';

const fmtFecha = (iso: string) => new Date(iso).toLocaleDateString('es-CL');

export default function FiadoDetalleModal({ cliente, onClose }: Props) {
  const { data: fiados = [], isLoading, error } = useFiadosClienteQuery(cliente.id);
  const { esAdmin } = useAuth();
  const abonar = useRegistrarAbono(cliente.id);
  const corregir = useCorregirAbono(cliente.id);
  const errorGuardar = abonar.error ?? corregir.error;

  const [abonando, setAbonando] = useState<string | null>(null);
  const [corrigiendo, setCorrigiendo] = useState<string | null>(null);

  const pendientes = fiados.filter((f) => f.estado === 'pendiente');
  const saldoTotal = pendientes.reduce((sum, f) => sum + f.saldoPendiente, 0);
  const montoPago = (pagoId: string) =>
    fiados.flatMap((f) => f.abonos).reduce((sum, a) => (a.pagoId === pagoId && !a.anulado ? sum + a.monto : sum), 0);

  const abrir = (que: { abono?: string; correccion?: string }) => {
    abonar.reset();
    corregir.reset();
    setAbonando(que.abono ?? null);
    setCorrigiendo(que.correccion ?? null);
  };

  const formulario = (saldo: number, fiadoId?: string) => (
    <AbonoForm
      saldo={saldo}
      guardando={abonar.isPending}
      onCancelar={() => abrir({})}
      onGuardar={(payload) => abonar.mutate({ fiadoId, payload }, { onSuccess: () => abrir({}) })}
    />
  );

  const lineaAbono = (a: AbonoFiado) => {
    const pago = montoPago(a.pagoId);
    return (
      <li key={a.id}>
        <div className="flex justify-between gap-2">
          <span className={cn(a.anulado && 'line-through')}>
            {fmtFecha(a.fecha)} · {MEDIO_LABEL[a.medioPago]}
            {a.notas ? ` · ${a.notas}` : ''}
            {!a.anulado && pago !== a.monto && ` · parte de un pago de ${clp(pago)}`}
          </span>
          <span className="flex items-center gap-2 shrink-0">
            {esAdmin && !a.anulado && corrigiendo !== a.id && (
              <button
                type="button"
                onClick={() => abrir({ correccion: a.id })}
                aria-label={`Corregir el abono de ${clp(pago)}`}
                className="text-orange-700 hover:underline"
              >
                Corregir
              </button>
            )}
            <span className={a.anulado ? 'line-through' : 'text-emerald-600 font-medium'}>{clp(a.monto)}</span>
          </span>
        </div>
        {a.anulado && (
          <p className="text-slate-400">
            Anulado{a.anulado.por && ` por ${a.anulado.por}`}
            {a.anulado.motivo && `: ${a.anulado.motivo}`}
          </p>
        )}
        {corrigiendo === a.id && (
          <CorregirAbono
            abono={a}
            montoPago={pago}
            maximo={saldoTotal + pago}
            guardando={corregir.isPending}
            onCancelar={() => abrir({})}
            onGuardar={(payload) => corregir.mutate({ pagoId: a.pagoId, payload }, { onSuccess: () => abrir({}) })}
          />
        )}
      </li>
    );
  };

  return (
    <Modal isOpen onClose={onClose} title={`Fiados · ${cliente.razonSocial}`}>
      <div className="space-y-4">
        <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
          <span className="text-sm font-medium text-slate-500">Saldo pendiente total</span>
          <span
            className={cn(
              'text-lg font-bold',
              saldoTotal > 0 ? 'text-amber-600' : 'text-emerald-600',
            )}
          >
            {clp(saldoTotal)}
          </span>
        </div>

        {pendientes.length > 1 &&
          (abonando === TODO ? (
            <div className="border border-slate-200 rounded-lg p-4 space-y-2">
              <p className="text-sm text-slate-600">El pago cubre primero la deuda más antigua.</p>
              {formulario(saldoTotal)}
            </div>
          ) : (
            <button
              onClick={() => abrir({ abono: TODO })}
              className="w-full py-2 text-sm bg-orange-600 hover:bg-orange-700 text-white font-medium rounded-lg transition-colors"
            >
              Abonar a toda la deuda
            </button>
          ))}

        {errorGuardar && (
          <p role="alert" className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {extractError(errorGuardar)}
          </p>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-12 gap-3 text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Cargando fiados...</span>
          </div>
        ) : error ? (
          <div className="flex items-center justify-center py-12 gap-3 text-rose-600">
            <AlertCircle className="w-5 h-5" />
            <span>Error al cargar fiados</span>
          </div>
        ) : fiados.length === 0 ? (
          <p className="py-12 text-center text-slate-400">Este cliente no tiene fiados registrados</p>
        ) : (
          <div className="space-y-3">
            {fiados.map((fiado) => {
              const pagado = fiado.estado === 'pagado';
              return (
                <div key={fiado.id} className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        {pagado ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-600" />
                        )}
                        <span className="font-medium text-slate-800">
                          {fiado.montoOriginal != null ? clp(fiado.montoOriginal) : '—'}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium capitalize',
                            pagado
                              ? 'bg-emerald-100 text-emerald-800'
                              : fiado.estado === 'anulado'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-amber-100 text-amber-800',
                          )}
                        >
                          {fiado.estado}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{fmtFecha(fiado.fecha)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-slate-500">Saldo</p>
                      <p
                        className={cn(
                          'font-semibold',
                          fiado.saldoPendiente > 0 ? 'text-amber-600' : 'text-emerald-600',
                        )}
                      >
                        {clp(fiado.saldoPendiente)}
                      </p>
                    </div>
                  </div>

                  {fiado.devuelto > 0 && (
                    <p className="flex justify-between gap-2 text-xs text-slate-500 border-t border-slate-100 pt-2">
                      <span>Productos devueltos</span>
                      <span className="text-emerald-600 font-medium">{clp(fiado.devuelto)}</span>
                    </p>
                  )}

                  {fiado.abonos.length > 0 && (
                    <ul className="text-xs text-slate-500 space-y-1 border-t border-slate-100 pt-2">
                      {fiado.abonos.map(lineaAbono)}
                    </ul>
                  )}

                  {fiado.estado === 'pendiente' &&
                    (abonando === fiado.id ? (
                      <div className="border-t border-slate-100 pt-3">{formulario(fiado.saldoPendiente, fiado.id)}</div>
                    ) : (
                      <button
                        onClick={() => abrir({ abono: fiado.id })}
                        className="w-full py-1.5 text-sm border border-orange-200 text-orange-700 font-medium rounded-lg hover:bg-orange-50 transition-colors"
                      >
                        Registrar abono
                      </button>
                    ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
