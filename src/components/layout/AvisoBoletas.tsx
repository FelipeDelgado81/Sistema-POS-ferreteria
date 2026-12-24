import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { emitirDeNuevo, getBoletas, marcarNotaCredito } from '@/services/boletasService';
import type { NotaPendiente } from '@/types';

const BOLETAS_KEY = ['boletas'];
const BOTON = 'ml-2 font-medium underline disabled:opacity-50';

// Lo ve también quien vende: una boleta atrasada no puede esperar al administrador.
export default function AvisoBoletas() {
  const { esAdmin } = useAuth();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: BOLETAS_KEY,
    queryFn: getBoletas,
    // Si está apagada no hace falta volver a preguntar.
    refetchInterval: (query) => (query.state.data?.activa === false ? false : 60 * 1000),
  });
  const marcar = useMutation({
    mutationFn: (nota: NotaPendiente) => marcarNotaCredito(nota),
    onSettled: () => qc.invalidateQueries({ queryKey: BOLETAS_KEY }),
  });
  const reemitir = useMutation({
    mutationFn: (id: string) => emitirDeNuevo(id),
    onSettled: () => qc.invalidateQueries({ queryKey: BOLETAS_KEY }),
  });
  if (!data?.activa || data.avisos.length + data.rechazadas.length + data.notas.length === 0) return null;

  return (
    <div role="alert" className="flex items-start gap-2 px-6 py-2 bg-amber-50 border-b border-amber-200 text-sm text-amber-900">
      <TriangleAlert className="h-4 w-4 shrink-0 mt-0.5" />
      <ul className="space-y-1 max-h-32 overflow-y-auto">
        {data.avisos.map((aviso) => <li key={aviso}>{aviso}</li>)}
        {data.rechazadas.map(({ id, folio, motivo }) => (
          <li key={id}>
            El SII rechazó la boleta N° {folio}: {motivo}.
            {esAdmin && (
              <button onClick={() => reemitir.mutate(id)} disabled={reemitir.isPending} className={BOTON}>
                Emitir de nuevo
              </button>
            )}
          </li>
        ))}
        {data.notas.map((nota) => (
          <li key={nota.id}>
            La boleta N° {nota.folio} necesita una nota de crédito por ${nota.monto.toLocaleString('es-CL')}.
            {esAdmin && (
              <button onClick={() => marcar.mutate(nota)} disabled={marcar.isPending} className={BOTON}>
                Ya la hice
              </button>
            )}
          </li>
        ))}
        {reemitir.isError && <li>No se pudo pedir la boleta de nuevo. Inténtalo otra vez.</li>}
        {marcar.isError && <li>No se pudo anotar la nota de crédito. Inténtalo de nuevo.</li>}
      </ul>
    </div>
  );
}
