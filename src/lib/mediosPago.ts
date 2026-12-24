import type { MedioPago } from '@/types';

export const MEDIO_LABEL: Record<MedioPago, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  fiado: 'Fiado',
  mixto: 'Efectivo + tarjeta',
};
