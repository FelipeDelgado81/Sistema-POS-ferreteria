import { Link } from 'react-router-dom';
import { ChevronRight, CircleCheck, TriangleAlert } from 'lucide-react';
import { useCajaPendiente, useCierresCaja } from '@/hooks/queries/useCajaQuery';
import { dia, money, textoDiferencia } from '@/pages/caja/formato';
import type { PanelData } from '@/types';
import Tarjeta from './Tarjeta';

export default function ParaRevisar({ datos }: { datos: PanelData }) {
  const { data: pendiente } = useCajaPendiente();
  const { data: cierres } = useCierresCaja();
  const { ventasSinCosto, fiados, inventario } = datos;
  const ultimo = cierres?.[0];

  const avisos: [ruta: string, texto: string][] = [];
  if (pendiente) avisos.push(['/caja', `La caja del ${dia(pendiente.fecha)} quedó abierta`]);
  if (ultimo && ultimo.diferencia !== 0) {
    avisos.push(['/caja', `${textoDiferencia(ultimo.diferencia)} en el cierre del ${dia(ultimo.fecha)}`]);
  }
  if (ventasSinCosto > 0) {
    avisos.push([
      '/inventario',
      `${money(ventasSinCosto)} vendidos este mes son de productos sin costo: la ganancia real es menor`,
    ]);
  }
  if (inventario.sinCosto > 0) {
    avisos.push([
      '/inventario',
      inventario.sinCosto === 1 ? 'Falta el costo de 1 producto' : `Falta el costo de ${inventario.sinCosto} productos`,
    ]);
  }
  if (fiados.atrasado > 0) avisos.push(['/clientes', `${money(fiados.atrasado)} fiados hace más de 30 días sin pagar`]);
  if (inventario.porContar > 0) {
    avisos.push([
      '/inventario',
      `Hay que contar ${inventario.porContar === 1 ? '1 producto' : `${inventario.porContar} productos`}: se vendió sin figurar en el stock`,
    ]);
  }
  if (inventario.bajoStock > 0) {
    avisos.push([
      '/inventario',
      inventario.bajoStock === 1 ? 'Hay que reponer 1 producto' : `Hay que reponer ${inventario.bajoStock} productos`,
    ]);
  }

  return (
    <Tarjeta titulo="Para revisar">
      {avisos.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-slate-600">
          <CircleCheck className="w-4 h-4 text-blue-600" />
          <span>Todo en orden</span>
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {avisos.map(([ruta, texto]) => (
            <li key={texto}>
              <Link to={ruta} className="flex items-center gap-2 py-2.5 text-sm text-slate-700 hover:text-blue-700">
                <TriangleAlert className="w-4 h-4 shrink-0 text-rose-600" />
                <span className="flex-1">{texto}</span>
                <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}
