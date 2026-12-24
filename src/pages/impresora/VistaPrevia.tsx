import { useVistaPrevia } from '@/hooks/queries/useImpresoraQuery';
import { cn } from '@/lib/utils';
import type { Impresora } from '@/types';

// Cada letra mide 0.6 de su tamaño en este tipo de letra: así el papel queda del ancho justo.
const LETRA = 0.6;

export default function VistaPrevia({ impresora }: { impresora: Impresora }) {
  const { data: lineas = [] } = useVistaPrevia(impresora);
  return (
    <div className="flex justify-center rounded-xl bg-slate-200 p-6 overflow-x-auto">
      <div className="h-fit bg-white px-4 py-6 shadow-md text-[13px] text-slate-900" aria-label="Vista previa del ticket">
        <div style={{ width: `${impresora.ancho * LETRA}em`, fontFamily: '"Liberation Mono", "Courier New", monospace' }}>
          {lineas.map(({ texto, centro, negrita, grande }, i) => (
            <pre
              key={i}
              style={{ fontFamily: 'inherit' }}
              className={cn('leading-snug', centro && 'text-center', negrita && 'font-bold', grande && 'text-[2em]')}
            >
              {texto}
            </pre>
          ))}
        </div>
      </div>
    </div>
  );
}
