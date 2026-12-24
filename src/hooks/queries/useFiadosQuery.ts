import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Fiado, AbonoForm, CorregirAbonoForm } from '@/types';
import { corregirAbono, getFiadosCliente, registrarAbono, registrarAbonoCliente } from '@/services/fiadosService';
import { CLIENTES_KEY } from './useClientesQuery';
import { CAJAS_KEY } from './useCajaQuery';

export const FIADOS_KEY = ['fiados'] as const;

export function useFiadosClienteQuery(clienteId: string | null) {
  return useQuery<Fiado[]>({
    queryKey: [...FIADOS_KEY, clienteId],
    queryFn: () => getFiadosCliente(clienteId as string),
    enabled: clienteId != null,
  });
}

function useCambioDeAbonos<T>(clienteId: string, mutationFn: (datos: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...FIADOS_KEY, clienteId] });
      qc.invalidateQueries({ queryKey: CLIENTES_KEY });
      qc.invalidateQueries({ queryKey: CAJAS_KEY });
    },
  });
}

// Sin `fiadoId`, el pago cubre todas las deudas del cliente.
export const useRegistrarAbono = (clienteId: string) =>
  useCambioDeAbonos(clienteId, ({ fiadoId, payload }: { fiadoId?: string; payload: AbonoForm }) =>
    fiadoId ? registrarAbono(fiadoId, payload) : registrarAbonoCliente(clienteId, payload),
  );

export const useCorregirAbono = (clienteId: string) =>
  useCambioDeAbonos(clienteId, ({ pagoId, payload }: { pagoId: string; payload: CorregirAbonoForm }) =>
    corregirAbono(pagoId, payload),
  );
