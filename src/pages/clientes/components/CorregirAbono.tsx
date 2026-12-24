import { useState } from 'react';
import type { AbonoFiado, CorregirAbonoForm } from '@/types';
import AbonoForm from './AbonoForm';

interface CorregirAbonoProps {
  abono: AbonoFiado;
  // Lo que se recibió en total: puede haber cubierto varias deudas.
  montoPago: number;
  // Todo lo que debería el cliente sin este pago.
  maximo: number;
  guardando: boolean;
  onCancelar: () => void;
  onGuardar: (correccion: CorregirAbonoForm) => void;
}

export default function CorregirAbono({ abono, montoPago, maximo, guardando, onCancelar, onGuardar }: CorregirAbonoProps) {
  const [anulando, setAnulando] = useState(false);

  return (
    <div className="my-2 p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-sm">
      <p className="font-medium text-slate-800">Escribe lo que de verdad pagó el cliente</p>
      <AbonoForm
        saldo={maximo}
        inicial={{ monto: montoPago, medioPago: abono.medioPago }}
        etiquetaNotas="Motivo (opcional)"
        textoGuardar="Guardar corrección"
        guardando={guardando}
        onCancelar={onCancelar}
        onGuardar={({ monto, medioPago, notas }) => onGuardar({ monto, medioPago, motivo: notas })}
      >
        <p className="text-xs text-slate-500">
          El efectivo se corrige en la caja del día del abono. Si esa caja ya se cerró, su cierre no cambia.
        </p>
      </AbonoForm>
      {anulando ? (
        <div className="flex items-center justify-between gap-2 text-rose-700">
          <span>Se borrará el pago y volverá la deuda.</span>
          <button
            type="button"
            disabled={guardando}
            onClick={() => onGuardar({ monto: 0, medioPago: abono.medioPago, motivo: undefined })}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-medium rounded-lg"
          >
            Sí, anular
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setAnulando(true)} className="text-rose-700 hover:underline">
          Anular el abono
        </button>
      )}
    </div>
  );
}
