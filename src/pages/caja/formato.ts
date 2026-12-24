import type { CajaLinea } from '@/types';

export const money = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;

export const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });

// `fecha` es un día del calendario (AAAA-MM-DD): pasarlo por Date lo correría de día.
export const dia = (fecha: string) => fecha.split('-').reverse().join('-');

export function montoLinea(l: CajaLinea): string {
  if (l.tipo === 'retiro' || l.tipo === 'devolucion') return `- ${money(l.monto)}`;
  if (l.tipo === 'apertura') return money(l.monto);
  return `+ ${money(l.monto)}`;
}

export function textoDiferencia(diferencia: number): string {
  if (diferencia === 0) return 'Cuadre exacto';
  return `${diferencia > 0 ? 'Sobrante' : 'Faltante'} de ${money(Math.abs(diferencia))}`;
}
