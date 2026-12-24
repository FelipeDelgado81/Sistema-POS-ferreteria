import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import Modal from '@/components/shared/Modal';
import { useCalculoDevolucion, useDevolverProductos } from '@/hooks/queries/useVentasQuery';
import { cantidadValida, formatearCantidad, leerDecimal, redondearCantidad } from '@/lib/cantidades';
import { extractError } from '@/lib/errores';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import { clp } from '@/lib/montos';
import type { DevolucionMontos, MedioAbono, VentaDetalle } from '@/types';

interface DevolverModalProps {
  venta: VentaDetalle;
  onClose: () => void;
}

// Lo que tiene que hacer quien atiende con la plata.
function instrucciones({ efectivo, otro, deuda }: DevolucionMontos, medio: MedioAbono): string[] {
  const lista = [];
  if (deuda > 0) lista.push(`Se descuentan ${clp(deuda)} de la deuda del cliente`);
  if (otro > 0) {
    lista.push(
      medio === 'tarjeta' ? `Devuelve ${clp(otro)} a la tarjeta, en la máquina de pago` : `Devuelve ${clp(otro)} por transferencia`,
    );
  }
  if (efectivo > 0) lista.push(`Entrega ${clp(efectivo)} en efectivo`);
  return lista.length > 0 ? lista : ['No hay plata que devolver'];
}

export default function DevolverModal({ venta, onClose }: DevolverModalProps) {
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [medio, setMedio] = useState<MedioAbono>(
    venta.mediosDevolucion.find((m) => m === venta.medioPago) ?? 'efectivo',
  );
  const [motivo, setMotivo] = useState('');
  const devolver = useDevolverProductos();

  const lineas = venta.items
    .map((item) => ({ ...item, queda: redondearCantidad(item.cantidad - item.cantidadDevuelta) }))
    .filter((item) => item.queda > 0)
    .map((item) => {
      const texto = textos[item.id] ?? '';
      const cantidad = leerDecimal(texto);
      // Vacío o 0: ese producto no se devuelve.
      const elegida = texto.trim() !== '' && texto.trim() !== '0';
      return { ...item, texto, cantidad, elegida, valida: !elegida || cantidadValida(cantidad, { unidad: item.unidad, stock: item.queda }) };
    });
  const elegidas = lineas.filter((l) => l.elegida);
  const listo = elegidas.length > 0 && lineas.every((l) => l.valida);

  const pedido = { items: elegidas.map((l) => ({ detalleId: l.id, cantidad: l.cantidad })), medio };
  const calculo = useCalculoDevolucion(venta.id, pedido, listo);
  const error = devolver.error ?? calculo.error;

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!listo || !calculo.data || devolver.isPending) return;
    devolver.mutate({ id: venta.id, ...pedido, motivo: motivo.trim() || undefined, esperado: calculo.data }, { onSuccess: onClose });
  };

  return (
    <Modal isOpen onClose={onClose} title="Devolver productos">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-slate-600">
          Escribe cuánto devuelve el cliente. Vuelve al stock: si viene fallado, después ajusta el stock en Inventario.
        </p>

        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {lineas.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-800 truncate">{l.productoNombre}</p>
                <p className={l.valida ? 'text-xs text-slate-500' : 'text-xs text-rose-600'}>
                  Se pueden devolver {formatearCantidad(l.queda, l.unidad)}
                </p>
              </div>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                aria-label={`Cantidad de ${l.productoNombre} a devolver`}
                aria-invalid={!l.valida}
                value={l.texto}
                onChange={(e) => setTextos((prev) => ({ ...prev, [l.id]: e.target.value }))}
                className="w-20 px-2 py-2 text-center font-medium border border-slate-300 rounded-lg focus:outline-none focus:border-orange-500 aria-invalid:border-rose-500"
              />
            </li>
          ))}
        </ul>

        {venta.mediosDevolucion.length > 1 && (
          <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
            Devolver con
            <select
              value={medio}
              onChange={(e) => setMedio(e.target.value as MedioAbono)}
              className="flex-1 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-orange-500"
            >
              {venta.mediosDevolucion.map((m) => (
                <option key={m} value={m}>{MEDIO_LABEL[m]}</option>
              ))}
            </select>
          </label>
        )}

        <div>
          <label htmlFor="devolver-motivo" className="block text-sm font-medium text-slate-700 mb-1">Motivo (opcional)</label>
          <input
            id="devolver-motivo"
            type="text"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-orange-500"
          />
        </div>

        {listo && calculo.data && (
          <ul className="bg-orange-50 border border-orange-100 rounded-xl p-4 space-y-1 font-semibold text-orange-800">
            {instrucciones(calculo.data, medio).map((texto) => (
              <li key={texto}>{texto}</li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {extractError(error)}
          </p>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 px-4 bg-white border border-slate-300 text-slate-700 font-medium rounded-xl hover:bg-slate-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!listo || !calculo.data || devolver.isPending}
            className="flex-1 py-3 px-4 bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-medium rounded-xl transition-colors flex justify-center items-center gap-2"
          >
            <Undo2 className="w-5 h-5" />
            {devolver.isPending ? 'Guardando...' : 'Confirmar devolución'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
