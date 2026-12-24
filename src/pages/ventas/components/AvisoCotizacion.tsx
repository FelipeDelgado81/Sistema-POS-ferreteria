import { dia } from '@/pages/cotizaciones/formato';
import type { CotizacionEnCarrito } from '../carritoCotizado';

interface AvisoCotizacionProps {
  cotizacion: CotizacionEnCarrito;
  onSoltar: () => void;
}

export default function AvisoCotizacion({ cotizacion: c, onSoltar }: AvisoCotizacionProps) {
  const vigente = c.estado === 'vigente';
  return (
    <div className="px-4 py-3 border-b border-amber-200 bg-amber-50 text-sm text-amber-900">
      <div className="flex justify-between items-start gap-3">
        <p className="font-semibold">
          Cotización N° {c.numero}
          {c.clienteNombre && ` · ${c.clienteNombre}`}
        </p>
        <button onClick={onSoltar} className="shrink-0 text-xs font-medium underline hover:no-underline">
          {vigente ? 'Usar precios de hoy' : 'Quitar cotización'}
        </button>
      </div>
      <p className="text-xs mt-0.5">
        {vigente
          ? `Se respetan sus precios hasta el ${dia(c.vence)}. Lo que agregues va al precio de hoy${c.descuento.tipo === 'none' ? '' : ' y sin su descuento'}.`
          : `Venció el ${dia(c.vence)}: se cobran los precios de hoy.`}
      </p>
      {c.faltan.length > 0 && <p className="text-xs mt-0.5">Ya no se vende: {c.faltan.join(', ')}.</p>}
    </div>
  );
}
