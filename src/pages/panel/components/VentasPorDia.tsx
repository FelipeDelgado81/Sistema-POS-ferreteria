import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dia, money } from '@/pages/caja/formato';
import type { PanelDia } from '@/types';
import Tarjeta from './Tarjeta';

// "2026-12-23" → "23/12"
const corta = (fecha: string) => fecha.slice(5).split('-').reverse().join('/');

const eje = (monto: number) => {
  if (monto >= 1_000_000) return `$${(monto / 1_000_000).toLocaleString('es-CL')} M`;
  return monto >= 10_000 ? `$${monto / 1000} mil` : money(monto);
};

function Detalle({ active, payload }: { active?: boolean; payload?: readonly { payload?: PanelDia }[] }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <div className="bg-white rounded-lg shadow-md border border-slate-200 px-3 py-2 text-sm text-slate-600">
      <p className="font-semibold text-slate-900">{dia(d.fecha)}</p>
      <p>Ventas con IVA: {money(d.ventas)}</p>
      <p>Ganancia sin IVA: {money(d.ganancia)}</p>
    </div>
  );
}

export default function VentasPorDia({ dias }: { dias: PanelDia[] }) {
  return (
    <Tarjeta titulo="Ventas de los últimos 30 días" className="lg:col-span-2">
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={dias}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" />
            <XAxis
              dataKey="fecha" tickFormatter={corta} minTickGap={24}
              axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }}
            />
            <YAxis
              tickFormatter={eje} width={72}
              axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }}
            />
            <Tooltip cursor={{ fill: '#f1f5f9' }} content={<Detalle />} />
            <Bar dataKey="ventas" fill="#0057B8" radius={[4, 4, 0, 0]} maxBarSize={24} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Tarjeta>
  );
}
