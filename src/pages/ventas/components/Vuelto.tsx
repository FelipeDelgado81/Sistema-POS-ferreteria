import { clp } from '@/lib/montos';
import { cn } from '@/lib/utils';

export default function Vuelto({ recibido, aPagar }: { recibido: number; aPagar: number }) {
  const falta = aPagar - recibido;
  return (
    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
      <div className="flex justify-between items-center">
        <span className="text-sm font-medium text-slate-600">Vuelto</span>
        <span className={cn('text-2xl font-bold', falta > 0 ? 'text-rose-500' : 'text-emerald-600')}>
          {clp(Math.max(0, -falta))}
        </span>
      </div>
      {recibido > 0 && falta > 0 && (
        <p className="text-xs font-medium text-rose-500 mt-2 text-right">Faltan {clp(falta)}</p>
      )}
    </div>
  );
}
