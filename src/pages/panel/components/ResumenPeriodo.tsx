import { ArrowDown, ArrowUp } from 'lucide-react';
import { sinIva } from '@/lib/montos';
import { money } from '@/pages/caja/formato';
import type { PanelPeriodo } from '@/types';
import Tarjeta from './Tarjeta';

interface ResumenPeriodoProps {
  titulo: string;
  periodo: PanelPeriodo;
  // Contra qué se compara: "el mes pasado".
  anterior: string;
}

function Comparacion({ variacion, anterior }: { variacion: number | null; anterior: string }) {
  if (variacion === null) return <p className="text-sm text-slate-500">Sin ventas para comparar con {anterior}</p>;
  if (variacion === 0) return <p className="text-sm text-slate-500">Igual que {anterior} a esta altura</p>;

  const subio = variacion > 0;
  const Flecha = subio ? ArrowUp : ArrowDown;
  return (
    <p className="flex items-center gap-1 text-sm text-slate-600">
      <Flecha className={subio ? 'w-4 h-4 text-blue-600' : 'w-4 h-4 text-rose-600'} />
      {`${Math.abs(variacion)}% ${subio ? 'más' : 'menos'} que ${anterior} a esta altura`}
    </p>
  );
}

export default function ResumenPeriodo({ titulo, periodo, anterior }: ResumenPeriodoProps) {
  const { ventas, ganancia, cantidad, variacion } = periodo;
  const neto = sinIva(ventas);

  return (
    <Tarjeta titulo={titulo}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <div>
          <p className="text-sm font-medium text-slate-500">Ventas con IVA</p>
          <p className="text-3xl font-bold text-slate-900">{money(ventas)}</p>
          <p className="text-sm text-slate-500">
            {cantidad === 1 ? '1 venta' : `${cantidad.toLocaleString('es-CL')} ventas`}
          </p>
        </div>
        <div>
          <p className="text-sm font-medium text-slate-500">Ganancia sin IVA</p>
          <p className="text-3xl font-bold text-slate-900">{money(ganancia)}</p>
          {neto > 0 && (
            <p className="text-sm text-slate-500">{`${Math.round((ganancia / neto) * 100)}% de las ventas sin IVA`}</p>
          )}
        </div>
      </div>
      <div className="mt-4 pt-4 border-t border-slate-100">
        <Comparacion variacion={variacion} anterior={anterior} />
      </div>
    </Tarjeta>
  );
}
