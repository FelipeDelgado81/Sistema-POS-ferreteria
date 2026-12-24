import { useState } from 'react';
import { FileDown, Printer } from 'lucide-react';
import type { Cotizacion } from '@/types';

const BOTON =
  'flex-1 py-2.5 px-4 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-medium rounded-lg transition-colors flex justify-center items-center gap-2';

export default function BotonesPapel({ cotizacion }: { cotizacion: Cotizacion }) {
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState(false);

  const crear = async (accion: 'imprimirCotizacion' | 'descargarCotizacion') => {
    setCreando(true);
    setError(false);
    try {
      // La librería de PDF pesa: se carga solo al usarla.
      const papel = await import('../cotizacionPdf');
      await papel[accion](cotizacion);
    } catch (err) {
      console.error('Error al crear el PDF', err);
      setError(true);
    } finally {
      setCreando(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-3">
        <button onClick={() => crear('imprimirCotizacion')} disabled={creando} className={BOTON}>
          <Printer className="w-4 h-4" />
          Imprimir
        </button>
        <button onClick={() => crear('descargarCotizacion')} disabled={creando} className={BOTON}>
          <FileDown className="w-4 h-4" />
          Guardar PDF
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          No se pudo crear el documento. Inténtalo de nuevo.
        </p>
      )}
    </div>
  );
}
