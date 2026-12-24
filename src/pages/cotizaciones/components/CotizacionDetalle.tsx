import { useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import Modal from '@/components/shared/Modal';
import { useCotizacion } from '@/hooks/queries/useCotizacionesQuery';
import { PRODUCTOS_KEY } from '@/hooks/queries/useProductosQuery';
import { formatearCantidad } from '@/lib/cantidades';
import { extractError } from '@/lib/errores';
import { clp } from '@/lib/montos';
import { carritoDeCotizacion } from '@/pages/ventas/carritoCotizado';
import { useCarrito } from '@/pages/ventas/hooks/useCarrito';
import { getProductos } from '@/services/productosService';
import type { Cotizacion } from '@/types';
import { dia, fechaCorta } from '../formato';
import BotonesPapel from './BotonesPapel';
import EstadoCotizacion from './EstadoCotizacion';

function explicarEstado({ estado, vence, descuentoMonto }: Cotizacion): string {
  if (estado === 'vendida') return 'Ya se vendió. La venta está en el Historial de Ventas.';
  if (estado === 'vencida') {
    return `Venció el ${dia(vence)}: al venderla se cobran los precios de hoy${descuentoMonto > 0 ? ', sin el descuento' : ''}.`;
  }
  return `Vale hasta el ${dia(vence)}: al venderla se cobran los precios cotizados.`;
}

export default function CotizacionDetalle({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: c, error } = useCotizacion(id);
  const { items: enCarrito, reemplazar } = useCarrito();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [cargando, setCargando] = useState(false);
  const [errorVenta, setErrorVenta] = useState('');

  const pasarAVenta = async (cotizacion: Cotizacion) => {
    setCargando(true);
    setErrorVenta('');
    try {
      // Los productos se piden de nuevo, para comparar con los precios de hoy.
      const productos = await qc.fetchQuery({ queryKey: PRODUCTOS_KEY, queryFn: getProductos, staleTime: 0 });
      reemplazar(carritoDeCotizacion(cotizacion, productos));
      navigate('/ventas');
    } catch (err) {
      setErrorVenta(extractError(err));
      setCargando(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={c ? `Cotización N° ${c.numero}` : 'Cotización'}>
      {!c && (
        <p className="py-6 text-center text-slate-500">
          {error ? `No se pudo cargar la cotización: ${extractError(error)}` : 'Cargando cotización…'}
        </p>
      )}
      {c && (
        <div className="space-y-4 text-sm">
          <div className="flex justify-between gap-3">
            <div>
              <p className="font-medium text-slate-800">{c.clienteNombre || 'Sin cliente'}</p>
              <p className="text-slate-500">
                {[fechaCorta(c.fecha), c.vendedorNombre, c.tipoPrecio === 'mayorista' && 'Precio mayorista'].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div><EstadoCotizacion estado={c.estado} /></div>
          </div>

          <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-slate-700">{explicarEstado(c)}</p>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="px-3 py-2 text-left">Producto</th>
                  <th className="px-3 py-2 text-center">Cant.</th>
                  <th className="px-3 py-2 text-right">Precio</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {c.items.map((it, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 text-slate-700">{it.nombre}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">{formatearCantidad(it.cantidad, it.unidad)}</td>
                    <td className="px-3 py-2 text-right">
                      {clp(it.precioUnitario)}
                      {c.estado !== 'vendida' && it.precioHoy !== it.precioUnitario && (
                        <span className="block text-xs font-medium text-amber-700">
                          {it.precioHoy === null ? 'Ya no se vende' : `Hoy vale ${clp(it.precioHoy)}`}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-medium">{clp(it.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1">
            {c.descuentoMonto > 0 && (
              <>
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{clp(c.subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Descuento</span>
                  <span>-{clp(c.descuentoMonto)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between text-lg font-bold text-slate-900">
              <span>Total cotizado</span>
              <span>{clp(c.total)}</span>
            </div>
          </div>

          <BotonesPapel cotizacion={c} />
          {c.estado !== 'vendida' && (
            <div className="space-y-2">
              {enCarrito.length > 0 && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-amber-800">
                  El carrito tiene {enCarrito.length} {enCarrito.length === 1 ? 'producto' : 'productos'} de una venta a medias:
                  se cambian por los de esta cotización.
                </p>
              )}
              {errorVenta && (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-rose-700">{errorVenta}</p>
              )}
              <button
                onClick={() => pasarAVenta(c)}
                disabled={cargando || c.items.every((it) => it.precioHoy === null)}
                className="w-full py-3 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium rounded-lg transition-colors flex justify-center items-center gap-2"
              >
                <ShoppingCart className="w-5 h-5" />
                {enCarrito.length > 0 ? 'Reemplazar el carrito' : 'Pasar a venta'}
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
