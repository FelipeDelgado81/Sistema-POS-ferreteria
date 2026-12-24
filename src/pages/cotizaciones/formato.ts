import type { CotizacionEstado } from '@/types';

// `fecha` es un día del calendario (AAAA-MM-DD): pasarlo por Date lo correría de día.
export const dia = (fecha: string) => fecha.split('-').reverse().join('-');

export const fechaCorta = (iso: string) => dia(new Date(iso).toLocaleDateString('en-CA'));

export const ESTADO: Record<CotizacionEstado, { nombre: string; color: string }> = {
  vigente: { nombre: 'Vigente', color: 'bg-blue-50 text-blue-700' },
  vencida: { nombre: 'Vencida', color: 'bg-amber-50 text-amber-700' },
  vendida: { nombre: 'Vendida', color: 'bg-slate-100 text-slate-700' },
};
