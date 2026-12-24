import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface TarjetaProps {
  titulo: string;
  className?: string;
  children: ReactNode;
}

export default function Tarjeta({ titulo, className, children }: TarjetaProps) {
  return (
    <section aria-label={titulo} className={cn('bg-white p-6 rounded-2xl shadow-sm border border-slate-100', className)}>
      <h2 className="text-lg font-semibold text-slate-800 mb-4">{titulo}</h2>
      {children}
    </section>
  );
}
