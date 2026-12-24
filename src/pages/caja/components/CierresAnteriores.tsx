import { useState } from 'react';
import Modal from '@/components/shared/Modal';
import { useCajaDetalle, useCierresCaja } from '@/hooks/queries/useCajaQuery';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import { cn } from '@/lib/utils';
import type { CierreCaja } from '@/types';
import { dia, hora, money, montoLinea, textoDiferencia } from '../formato';

const colorDiferencia = (diferencia: number) => (diferencia === 0 ? 'text-emerald-600' : 'text-rose-600');

export default function CierresAnteriores() {
  const { data: cierres = [], isLoading, isError } = useCierresCaja();
  const [elegido, setElegido] = useState<CierreCaja | null>(null);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      <h2 className="p-4 border-b border-slate-200 bg-slate-50 font-semibold text-slate-800">Cierres anteriores</h2>
      {isLoading || isError || cierres.length === 0 ? (
        <p className={cn('p-6 text-center text-sm', isError ? 'text-rose-600' : 'text-slate-500')}>
          {isLoading ? 'Cargando cierres…' : isError ? 'No se pudieron cargar los cierres.' : 'Todavía no hay cierres.'}
        </p>
      ) : (
        <div className="overflow-auto max-h-96">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-800 font-semibold border-b border-slate-200 sticky top-0">
              <tr>
                <th className="px-6 py-3">Día</th>
                <th className="px-6 py-3 text-right">Ventas en efectivo</th>
                <th className="px-6 py-3 text-right">Esperado</th>
                <th className="px-6 py-3 text-right">Contado</th>
                <th className="px-6 py-3">Resultado</th>
                <th className="px-6 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cierres.map((c) => (
                <tr key={c.id}>
                  <td className="px-6 py-3 font-medium text-slate-900">{dia(c.fecha)}</td>
                  <td className="px-6 py-3 text-right">{money(c.ventasEfectivo)}</td>
                  <td className="px-6 py-3 text-right">{money(c.efectivoEsperado)}</td>
                  <td className="px-6 py-3 text-right">{money(c.efectivoFisico)}</td>
                  <td className={cn('px-6 py-3 font-medium', colorDiferencia(c.diferencia))}>
                    {textoDiferencia(c.diferencia)}
                  </td>
                  <td className="px-6 py-3 text-right">
                    <button
                      onClick={() => setElegido(c)}
                      aria-label={`Ver el cierre del ${dia(c.fecha)}`}
                      className="text-orange-600 hover:text-orange-800 font-medium"
                    >
                      Ver
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {elegido && <DetalleCierre cierre={elegido} onClose={() => setElegido(null)} />}
    </div>
  );
}

function DetalleCierre({ cierre, onClose }: { cierre: CierreCaja; onClose: () => void }) {
  const { data: caja, isError } = useCajaDetalle(cierre.id);

  return (
    <Modal isOpen onClose={onClose} title={`Cierre del ${dia(cierre.fecha)}`}>
      {!caja ? (
        <p className={cn('py-6 text-center', isError ? 'text-rose-600' : 'text-slate-500')}>
          {isError ? 'No se pudo cargar el cierre.' : 'Cargando…'}
        </p>
      ) : (
        <div className="space-y-4 text-sm text-slate-600">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
            {(
              [
                [MEDIO_LABEL.efectivo, caja.ventasEfectivo],
                [MEDIO_LABEL.tarjeta, caja.ventasTarjeta],
                [MEDIO_LABEL.transferencia, caja.ventasTransferencia],
                [MEDIO_LABEL.fiado, caja.ventasFiado],
                ...(caja.abonosTarjeta > 0 ? [['Abonos con tarjeta', caja.abonosTarjeta] as const] : []),
                ...(caja.abonosTransferencia > 0 ? [['Abonos por transferencia', caja.abonosTransferencia] as const] : []),
                ['Esperado en caja', cierre.efectivoEsperado],
                ['Contado', cierre.efectivoFisico],
              ] as const
            ).map(([nombre, monto]) => (
              <div key={nombre} className="flex justify-between">
                <dt>{nombre}</dt>
                <dd className="font-medium text-slate-900">{money(monto)}</dd>
              </div>
            ))}
          </dl>
          <p className={cn('font-semibold', colorDiferencia(cierre.diferencia))}>{textoDiferencia(cierre.diferencia)}</p>
          {caja.cerradaPor && <p>La cerró {caja.cerradaPor}</p>}
          <ul className="divide-y divide-slate-100 border-t border-slate-200">
            {caja.lineas.map((l, i) => (
              <li key={i} className="flex justify-between gap-3 py-2">
                <span>
                  {hora(l.hora)} · {l.descripcion}
                  {l.usuario && ` · ${l.usuario}`}
                </span>
                <span className="font-medium text-slate-900 whitespace-nowrap">{montoLinea(l)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
