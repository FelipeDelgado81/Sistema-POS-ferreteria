import { useState } from 'react';
import { Printer, Receipt, Undo2, Eye, Ban, Banknote, CreditCard, Clock, Landmark, Split, XCircle, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatearCantidad } from '@/lib/cantidades';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import Modal from '@/components/shared/Modal';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import type { MedioPago, VentaEstado, VentaListItem } from '@/types';
import { useAuth } from '@/hooks/useAuth';
import { useImpresoraQuery, useImprimirCopia } from '@/hooks/queries/useImpresoraQuery';
import { extractError } from '@/lib/errores';
import DevolverModal from './components/DevolverModal';
import { useHistorialVentas } from './hooks/useHistorialVentas';

const money = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-CL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const esDeHoy = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

const MEDIO_ESTILO: Record<MedioPago, { Icono: LucideIcon; color: string }> = {
  efectivo: { Icono: Banknote, color: 'bg-emerald-50 text-emerald-700' },
  tarjeta: { Icono: CreditCard, color: 'bg-blue-50 text-blue-700' },
  transferencia: { Icono: Landmark, color: 'bg-violet-50 text-violet-700' },
  fiado: { Icono: Clock, color: 'bg-amber-50 text-amber-700' },
  mixto: { Icono: Split, color: 'bg-teal-50 text-teal-700' },
};

function MedioBadge({ medio }: { medio: MedioPago }) {
  const { Icono, color } = MEDIO_ESTILO[medio];
  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium', color)}>
      <Icono className="w-3.5 h-3.5" />
      {MEDIO_LABEL[medio]}
    </span>
  );
}

function EstadoBadge({ venta: { estado, total, devuelto } }: { venta: VentaListItem }) {
  if (estado === 'anulada') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700">
        <XCircle className="w-3.5 h-3.5" />
        Anulada
      </span>
    );
  }
  if (devuelto > 0) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-orange-50 text-orange-700">
        <Undo2 className="w-3.5 h-3.5" />
        {devuelto === total ? 'Devuelta' : 'Con devolución'}
      </span>
    );
  }
  return (
    <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
      Completada
    </span>
  );
}

function AvisoError({ mensaje }: { mensaje: string }) {
  return (
    <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
      {mensaje}
    </p>
  );
}

export default function Historial() {
  const h = useHistorialVentas();
  const { esAdmin } = useAuth();
  const { data: impresora } = useImpresoraQuery();
  const copia = useImprimirCopia();
  const venta = h.detalle.data;
  const [devolviendo, setDevolviendo] = useState(false);
  const quedaPorDevolver = venta?.items.some((it) => it.cantidadDevuelta < it.cantidad);
  // La de hoy deja de sumar en la caja abierta. La de otro día ya se cerró: si se
  // devuelve el efectivo, sale de la caja de hoy.
  const marcada = h.ventas.find((v) => v.id === h.ventaAAnular);
  const preguntarEfectivo = marcada != null && marcada.pagoEfectivo > 0 && !esDeHoy(marcada.fecha);

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Historial de Ventas</h1>
          <p className="text-slate-500">Consulta, revisa el detalle y anula ventas</p>
        </div>
        <div className="bg-white px-5 py-3 rounded-xl border border-slate-200 shadow-sm">
          <p className="text-sm text-slate-500 font-medium">Total del período</p>
          <p className="text-xl font-bold text-slate-800">{money(h.totalPeriodo)}</p>
        </div>
      </div>

      {h.anularError && !h.selectedId && <AvisoError mensaje={h.anularError} />}

      {h.listaIncompleta && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          Se muestran solo las 200 ventas más recientes, y el total suma solo esas. Acota las fechas para ver el resto.
        </p>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Desde</label>
          <input
            type="date"
            value={h.filtros.desde || ''}
            onChange={(e) => h.setFiltro('desde', e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Hasta</label>
          <input
            type="date"
            value={h.filtros.hasta || ''}
            onChange={(e) => h.setFiltro('hasta', e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Medio de pago</label>
          <select
            value={h.filtros.medioPago || ''}
            onChange={(e) => h.setFiltro('medioPago', e.target.value as MedioPago | '')}
            className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500"
          >
            <option value="">Todos</option>
            {Object.entries(MEDIO_LABEL).map(([valor, nombre]) => (
              <option key={valor} value={valor}>{nombre}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Estado</label>
          <select
            value={h.filtros.estado || ''}
            onChange={(e) => h.setFiltro('estado', e.target.value as VentaEstado | '')}
            className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-slate-500"
          >
            <option value="">Todos</option>
            <option value="completada">Completada</option>
            <option value="anulada">Anulada</option>
          </select>
        </div>
        <button
          onClick={h.limpiarFiltros}
          className="px-4 py-2 text-slate-600 hover:text-slate-900 font-medium transition-colors"
        >
          Limpiar
        </button>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-800 font-semibold border-b border-slate-200">
              <tr>
                <th className="px-6 py-4">Fecha</th>
                <th className="px-6 py-4">Cliente</th>
                <th className="px-6 py-4">Vendedor</th>
                <th className="px-6 py-4">Medio</th>
                <th className="px-6 py-4">Estado</th>
                <th className="px-6 py-4 text-right">Total</th>
                <th className="px-6 py-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {h.loading && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-slate-500">
                    Cargando ventas…
                  </td>
                </tr>
              )}
              {h.isError && !h.loading && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-rose-600">
                    No se pudieron cargar las ventas.
                  </td>
                </tr>
              )}
              {!h.loading && !h.isError && h.ventas.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-slate-500">
                    <Receipt className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    No se encontraron ventas con esos filtros.
                  </td>
                </tr>
              )}
              {h.ventas.map((v) => (
                <tr key={v.id} className={cn(v.estado === 'anulada' && 'bg-rose-50/40 text-slate-400')}>
                  <td className="px-6 py-4 whitespace-nowrap">{fechaHora(v.fecha)}</td>
                  <td className="px-6 py-4">{v.clienteNombre || 'Sin cliente'}</td>
                  <td className="px-6 py-4">{v.vendedorNombre || '—'}</td>
                  <td className="px-6 py-4"><MedioBadge medio={v.medioPago} /></td>
                  <td className="px-6 py-4"><EstadoBadge venta={v} /></td>
                  <td className="px-6 py-4 text-right font-semibold text-slate-800">
                    {money(v.total)}
                    {v.devuelto > 0 && (
                      <span className="block text-xs font-normal text-rose-600">- {money(v.devuelto)} devuelto</span>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => h.setSelectedId(v.id)}
                        className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                        title="Ver detalle"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {esAdmin && v.estado === 'completada' && v.devuelto === 0 && (
                        <button
                          onClick={() => h.setVentaAAnular(v.id)}
                          className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Anular venta"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detalle */}
      <Modal isOpen={h.selectedId !== null} onClose={() => h.setSelectedId(null)} title="Detalle de Venta">
        {h.detalle.isLoading && <p className="text-slate-500 py-6 text-center">Cargando detalle…</p>}
        {venta && (
          <div className="space-y-4">
            <div className="flex justify-between text-sm">
              <div>
                <p className="text-slate-500">Fecha</p>
                <p className="font-medium text-slate-800">{fechaHora(venta.fecha)}</p>
              </div>
              <div className="text-right">
                <p className="text-slate-500">Estado</p>
                <EstadoBadge venta={venta} />
              </div>
            </div>
            <div className="flex justify-between text-sm">
              <div>
                <p className="text-slate-500">Cliente</p>
                <p className="font-medium text-slate-800">{venta.clienteNombre || 'Sin cliente'}</p>
              </div>
              <div className="text-right">
                <p className="text-slate-500">Medio de pago</p>
                <MedioBadge medio={venta.medioPago} />
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-700">
                  <tr>
                    <th className="px-3 py-2 text-left">Producto</th>
                    <th className="px-3 py-2 text-center">Cant.</th>
                    <th className="px-3 py-2 text-right">Precio</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {venta.items.map((it, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 text-slate-700">{it.productoNombre}</td>
                      <td className="px-3 py-2 text-center">{formatearCantidad(it.cantidad, it.unidad)}</td>
                      <td className="px-3 py-2 text-right">{money(it.precioUnitario)}</td>
                      <td className="px-3 py-2 text-right font-medium">{money(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{money(venta.subtotal)}</span>
              </div>
              {venta.descuentoMonto > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>Descuento</span>
                  <span>- {money(venta.descuentoMonto)}</span>
                </div>
              )}
              <div className="flex justify-between text-lg font-bold text-slate-900 pt-1">
                <span>Total</span>
                <span>{money(venta.total)}</span>
              </div>
              {venta.redondeo !== 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Redondeo del efectivo</span>
                  <span>{venta.redondeo > 0 ? '+' : '-'} {money(Math.abs(venta.redondeo))}</span>
                </div>
              )}
              {venta.medioPago === 'mixto' && (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>Con tarjeta</span>
                    <span>{money(venta.pagoTarjeta)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>En efectivo</span>
                    <span>{money(venta.pagoEfectivo)}</span>
                  </div>
                </>
              )}
              {venta.pagoEfectivo > 0 && venta.montoRecibido != null && (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>Recibido</span>
                    <span>{money(venta.montoRecibido)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Vuelto</span>
                    <span>{money(venta.vuelto ?? 0)}</span>
                  </div>
                </>
              )}
            </div>

            {venta.devoluciones.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 pt-3 text-sm">
                <p className="font-semibold text-slate-800">Devoluciones</p>
                {venta.devoluciones.map((d) => (
                  <div key={d.id} className="flex justify-between gap-3 text-slate-600">
                    <div>
                      <p>{d.items.map((it) => `${formatearCantidad(it.cantidad, it.unidad)} de ${it.productoNombre}`).join(', ')}</p>
                      <p className="text-xs text-slate-500">
                        {[
                          fechaHora(d.fecha),
                          d.usuario,
                          d.motivo,
                          d.efectivo > 0 && `${money(d.efectivo)} en efectivo`,
                          d.otro > 0 && d.medioOtro && `${money(d.otro)} con ${MEDIO_LABEL[d.medioOtro].toLowerCase()}`,
                          d.deuda > 0 && `${money(d.deuda)} menos de deuda`,
                        ].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className="whitespace-nowrap text-rose-600">- {money(d.monto)}</span>
                  </div>
                ))}
              </div>
            )}

            {h.anularError && <AvisoError mensaje={h.anularError} />}
            {copia.error && copia.variables === venta.id && <AvisoError mensaje={extractError(copia.error)} />}

            {impresora?.nombre && (
              <button
                onClick={() => copia.mutate(venta.id)}
                disabled={copia.isPending}
                className="w-full py-2.5 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-medium rounded-lg transition-colors flex justify-center items-center gap-2"
              >
                <Printer className="w-4 h-4" />
                Imprimir copia del ticket
              </button>
            )}

            {esAdmin && venta.estado === 'completada' && quedaPorDevolver && (
              <button
                onClick={() => setDevolviendo(true)}
                className="w-full py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-medium rounded-lg transition-colors flex justify-center items-center gap-2"
              >
                <Undo2 className="w-4 h-4" />
                Devolver productos
              </button>
            )}

            {esAdmin && venta.estado === 'completada' && venta.devoluciones.length === 0 && (
              <button
                onClick={() => h.setVentaAAnular(venta.id)}
                className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-medium rounded-lg transition-colors flex justify-center items-center gap-2"
              >
                <Ban className="w-4 h-4" />
                Anular Venta
              </button>
            )}
          </div>
        )}
      </Modal>

      {devolviendo && venta && <DevolverModal venta={venta} onClose={() => setDevolviendo(false)} />}

      <ConfirmDialog
        isOpen={h.ventaAAnular !== null}
        onClose={() => h.setVentaAAnular(null)}
        onConfirm={h.handleAnular}
        title="Anular venta"
        message="Esta acción repondrá el stock, marcará la venta como anulada y, si es fiada, anulará la deuda. ¿Continuar?"
        confirmText="Anular"
      >
        {marcada && preguntarEfectivo && (
          <label className="flex items-start gap-3 w-full text-left rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={h.devolverEfectivo}
              onChange={(e) => h.setDevolverEfectivo(e.target.checked)}
              className="mt-1"
            />
            <span>
              Devolví {money(marcada.pagoEfectivo)} en efectivo al cliente.
              <span className="block text-slate-500">Se descuenta de la caja de hoy.</span>
            </span>
          </label>
        )}
      </ConfirmDialog>
    </div>
  );
}
