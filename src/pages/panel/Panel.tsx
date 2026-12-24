import type { ReactNode } from 'react';
import { useCajaActual } from '@/hooks/queries/useCajaQuery';
import { usePanelQuery } from '@/hooks/queries/usePanelQuery';
import { formatearCantidad } from '@/lib/cantidades';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import { money, textoDiferencia } from '@/pages/caja/formato';
import type { PanelData } from '@/types';
import ParaRevisar from './components/ParaRevisar';
import ResumenPeriodo from './components/ResumenPeriodo';
import Tarjeta from './components/Tarjeta';
import VentasPorDia from './components/VentasPorDia';

const MEDIOS = ['efectivo', 'tarjeta', 'transferencia', 'fiado'] as const;

export default function Panel() {
  const { data, isError } = usePanelQuery();

  // Si falla una actualización se siguen mostrando las últimas cifras.
  if (!data) {
    return (
      <p className={isError ? 'py-20 text-center text-rose-600' : 'py-20 text-center text-slate-500'}>
        {isError ? 'No se pudo cargar el panel.' : 'Cargando el panel…'}
      </p>
    );
  }

  const { fiados, inventario } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Panel del dueño</h1>
        <p className="text-slate-500">Cómo va el negocio, de un vistazo</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ResumenPeriodo titulo="Hoy" periodo={data.hoy} anterior="el mismo día de la semana pasada" />
        <ResumenPeriodo titulo="Este mes" periodo={data.mes} anterior="el mes pasado" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <VentasPorDia dias={data.dias} />
        <ParaRevisar datos={data} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
        <MediosDePago montos={data.mediosPago} />
        <CajaDeHoy />
        <Tarjeta titulo="Fiado por cobrar">
          <Cifra monto={fiados.total}>
            {fiados.clientes === 1 ? '1 cliente debe' : `${fiados.clientes} clientes deben`}
          </Cifra>
        </Tarjeta>
        <Tarjeta titulo="Mercadería en stock">
          <Cifra monto={inventario.valor}>Lo que costó, sin IVA</Cifra>
        </Tarjeta>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Tarjeta titulo="Productos que más ganancia dejaron este mes">
          <Lista
            vacio="Aún no hay ventas este mes"
            filas={data.productos.map((p) => [
              p.nombre, `${formatearCantidad(p.cantidad, p.unidad)} · ${money(p.ventas)} en ventas`, money(p.ganancia),
            ])}
          />
        </Tarjeta>
        <Tarjeta titulo="Lo más urgente de reponer">
          <Lista
            vacio="Ningún producto bajo su mínimo"
            filas={inventario.porReponer.map((p) => [
              p.nombre, `Mínimo ${formatearCantidad(p.minimo, p.unidad)}`,
              p.stock === 0 ? 'Agotado' : `Quedan ${formatearCantidad(p.stock, p.unidad)}`,
            ])}
          />
        </Tarjeta>
      </div>
    </div>
  );
}

function Cifra({ monto, children }: { monto: number; children: ReactNode }) {
  return (
    <>
      <p className="text-2xl font-bold text-slate-900">{money(monto)}</p>
      <p className="mt-1 text-sm text-slate-500">{children}</p>
    </>
  );
}

function CajaDeHoy() {
  const { data: caja, isError } = useCajaActual();

  return (
    <Tarjeta titulo="Caja de hoy">
      {isError ? (
        <p className="text-sm text-rose-600">No se pudo cargar la caja.</p>
      ) : caja ? (
        <Cifra monto={caja.efectivoEsperado}>
          {caja.diferencia === null
            ? 'Efectivo que debería haber ahora'
            : `Cerrada · ${textoDiferencia(caja.diferencia)}`}
        </Cifra>
      ) : (
        <p className="text-sm text-slate-500">{caja === null ? 'Todavía no se abre' : 'Cargando…'}</p>
      )}
    </Tarjeta>
  );
}

function MediosDePago({ montos }: { montos: PanelData['mediosPago'] }) {
  const total = MEDIOS.reduce((suma, m) => suma + montos[m], 0);

  return (
    <Tarjeta titulo="Cómo pagaron este mes">
      <ul className="space-y-3 text-sm">
        {MEDIOS.map((m) => (
          <li key={m}>
            <div className="flex justify-between gap-2 text-slate-600">
              <span>{MEDIO_LABEL[m]}</span>
              <span className="font-medium text-slate-900">{money(montos[m])}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-blue-50">
              <div
                className="h-2 rounded-full bg-blue-600"
                style={{ width: `${total > 0 ? (montos[m] / total) * 100 : 0}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}

function Lista({ filas, vacio }: { filas: [nombre: string, detalle: string, valor: string][]; vacio: string }) {
  if (filas.length === 0) return <p className="text-sm text-slate-500">{vacio}</p>;

  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {filas.map(([nombre, detalle, valor]) => (
        <li key={nombre} className="flex items-center justify-between gap-4 py-2.5">
          <div className="min-w-0">
            <p className="font-medium text-slate-800 truncate" title={nombre}>{nombre}</p>
            <p className="text-slate-500">{detalle}</p>
          </div>
          <span className="font-semibold text-slate-900 whitespace-nowrap">{valor}</span>
        </li>
      ))}
    </ul>
  );
}
