import { useState } from 'react';
import { Eye, FileText } from 'lucide-react';
import { useCotizacionesQuery } from '@/hooks/queries/useCotizacionesQuery';
import { extractError } from '@/lib/errores';
import { clp } from '@/lib/montos';
import type { CotizacionesFiltros } from '@/types';
import CotizacionDetalle from './components/CotizacionDetalle';
import EstadoCotizacion from './components/EstadoCotizacion';
import { ESTADO, dia, fechaCorta } from './formato';

// Mismo máximo que entrega GET /api/cotizaciones.
const MAX_COTIZACIONES = 200;
const CAMPO = 'px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500';

export default function Cotizaciones() {
  const [filtros, setFiltros] = useState<CotizacionesFiltros>({ buscar: '', estado: '' });
  const [abierta, setAbierta] = useState<string | null>(null);
  const { data: cotizaciones = [], isLoading, error } = useCotizacionesQuery(filtros);

  const mensaje = isLoading
    ? 'Cargando cotizaciones…'
    : error
      ? `No se pudieron cargar las cotizaciones: ${extractError(error)}`
      : cotizaciones.length > 0
        ? null
        : filtros.buscar || filtros.estado
          ? 'No hay cotizaciones con esa búsqueda.'
          : 'Todavía no hay cotizaciones. Se crean en el Punto de Venta, con el botón Cotización.';

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Cotizaciones</h1>
        <p className="text-slate-500">Busca una cotización para imprimirla o pasarla a venta</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-60">
          <label htmlFor="cotizaciones-buscar" className="block text-xs font-medium text-slate-500 mb-1">Buscar</label>
          <input
            id="cotizaciones-buscar"
            type="search"
            autoFocus
            value={filtros.buscar}
            onChange={(e) => setFiltros((prev) => ({ ...prev, buscar: e.target.value }))}
            placeholder="Número, o nombre, RUT o teléfono del cliente"
            className={`w-full ${CAMPO}`}
          />
        </div>
        <div>
          <label htmlFor="cotizaciones-estado" className="block text-xs font-medium text-slate-500 mb-1">Estado</label>
          <select
            id="cotizaciones-estado"
            value={filtros.estado}
            onChange={(e) => setFiltros((prev) => ({ ...prev, estado: e.target.value as CotizacionesFiltros['estado'] }))}
            className={CAMPO}
          >
            <option value="">Todas</option>
            {Object.entries(ESTADO).map(([valor, { nombre }]) => (
              <option key={valor} value={valor}>{nombre}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50 text-slate-800 font-semibold border-b border-slate-200">
            <tr>
              <th className="px-6 py-4">N°</th>
              <th className="px-6 py-4">Fecha</th>
              <th className="px-6 py-4">Cliente</th>
              <th className="px-6 py-4">Vendedor</th>
              <th className="px-6 py-4">Vale hasta</th>
              <th className="px-6 py-4">Estado</th>
              <th className="px-6 py-4 text-right">Total</th>
              <th className="px-6 py-4"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {mensaje && (
              <tr>
                <td colSpan={8} className="px-6 py-10 text-center text-slate-500">
                  <FileText className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                  {mensaje}
                </td>
              </tr>
            )}
            {cotizaciones.map((c) => (
              <tr key={c.id}>
                <td className="px-6 py-4 font-semibold text-slate-800">{c.numero}</td>
                <td className="px-6 py-4 whitespace-nowrap">{fechaCorta(c.fecha)}</td>
                <td className="px-6 py-4">{c.clienteNombre || 'Sin cliente'}</td>
                <td className="px-6 py-4">{c.vendedorNombre || '—'}</td>
                <td className="px-6 py-4 whitespace-nowrap">{dia(c.vence)}</td>
                <td className="px-6 py-4"><EstadoCotizacion estado={c.estado} /></td>
                <td className="px-6 py-4 text-right font-semibold text-slate-800">{clp(c.total)}</td>
                <td className="px-6 py-4 text-right">
                  <button
                    onClick={() => setAbierta(c.id)}
                    aria-label={`Ver cotización N° ${c.numero}`}
                    title="Ver, imprimir o vender"
                    className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cotizaciones.length >= MAX_COTIZACIONES && (
        <p className="text-center text-sm text-slate-500">
          Se muestran las {MAX_COTIZACIONES} más recientes. Busca por número o cliente para ver otras.
        </p>
      )}

      {abierta && <CotizacionDetalle id={abierta} onClose={() => setAbierta(null)} />}
    </div>
  );
}
