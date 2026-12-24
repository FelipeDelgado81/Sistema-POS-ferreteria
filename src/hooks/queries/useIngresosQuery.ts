import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { CreateIngresoPayload, Ingreso } from '@/types';
import { createIngreso, getIngresos } from '@/services/ingresosService';
import { PRODUCTOS_KEY } from './useProductosQuery';

export const INGRESOS_KEY = ['ingresos'] as const;

export function useIngresosQuery() {
  return useQuery<Ingreso[]>({
    queryKey: INGRESOS_KEY,
    queryFn: getIngresos,
  });
}

export function useCreateIngreso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateIngresoPayload) => createIngreso(payload),
    // También al fallar: si se cortó la conexión, el ingreso pudo guardarse.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: PRODUCTOS_KEY });
      qc.invalidateQueries({ queryKey: INGRESOS_KEY });
    },
  });
}
