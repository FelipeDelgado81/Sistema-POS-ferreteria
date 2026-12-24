import { useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import { clp, redondearEfectivo } from '@/lib/montos';
import type { AbonoForm as Abono, MedioAbono } from '@/types';

const MEDIOS: MedioAbono[] = ['efectivo', 'transferencia', 'tarjeta'];
const CAMPO =
  'w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500';
const SECUNDARIO =
  'flex-1 py-1.5 text-sm bg-white border border-slate-300 text-slate-700 font-medium rounded-lg hover:bg-slate-50 transition-colors';

// En efectivo, la deuda completa se paga redondeada, y eso puede ser más que el saldo.
const maximoAbono = (saldo: number, medio: MedioAbono) =>
  medio === 'efectivo' ? Math.max(saldo, redondearEfectivo(saldo)) : saldo;

interface AbonoFormProps {
  // Lo máximo que se puede abonar.
  saldo: number;
  inicial?: Pick<Abono, 'monto' | 'medioPago'>;
  etiquetaNotas?: string;
  textoGuardar?: string;
  guardando: boolean;
  onCancelar: () => void;
  onGuardar: (abono: Abono) => void;
  children?: ReactNode;
}

export default function AbonoForm({
  saldo,
  inicial,
  etiquetaNotas = 'Notas (opcional)',
  textoGuardar = 'Registrar abono',
  guardando,
  onCancelar,
  onGuardar,
  children,
}: AbonoFormProps) {
  const [monto, setMonto] = useState(inicial ? String(inicial.monto) : '');
  const [medioPago, setMedioPago] = useState<MedioAbono>(inicial?.medioPago ?? 'efectivo');
  const [notas, setNotas] = useState('');

  const maximo = maximoAbono(saldo, medioPago);
  const valido = Number(monto) > 0 && Number(monto) <= maximo;

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (valido && !guardando) onGuardar({ monto: Number(monto), medioPago, notas: notas.trim() || undefined });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <input
        type="number"
        autoFocus
        min={1}
        max={maximo}
        step="any"
        placeholder={`Monto (máx ${clp(saldo)})`}
        value={monto}
        onChange={(e) => setMonto(e.target.value)}
        className={CAMPO}
      />
      <label className="flex items-center gap-2 text-sm text-slate-600">
        Pagado con
        <select value={medioPago} onChange={(e) => setMedioPago(e.target.value as MedioAbono)} className={CAMPO}>
          {MEDIOS.map((m) => (
            <option key={m} value={m}>{MEDIO_LABEL[m]}</option>
          ))}
        </select>
      </label>
      {!inicial && medioPago === 'efectivo' && saldo > 5 && saldo % 10 !== 0 && (
        <p className="text-xs text-slate-500">En efectivo, toda la deuda se paga con {clp(redondearEfectivo(saldo))}.</p>
      )}
      <input
        type="text"
        placeholder={etiquetaNotas}
        value={notas}
        onChange={(e) => setNotas(e.target.value)}
        className={CAMPO}
      />
      {children}
      <div className="flex gap-2">
        <button type="button" onClick={onCancelar} className={SECUNDARIO}>
          Cancelar
        </button>
        <button
          type="submit"
          disabled={guardando || !valido}
          className="flex-1 py-1.5 text-sm bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
        >
          {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
          {textoGuardar}
        </button>
      </div>
    </form>
  );
}
