import { cn } from '@/lib/utils';
import type { CotizacionEstado } from '@/types';
import { ESTADO } from '../formato';

export default function EstadoCotizacion({ estado }: { estado: CotizacionEstado }) {
  return (
    <span className={cn('px-2.5 py-1 rounded-full text-xs font-medium', ESTADO[estado].color)}>{ESTADO[estado].nombre}</span>
  );
}
