import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { AnularVentaForm, VentaListItem, VentaDetalle, VentasFiltros } from '@/types';
import { CAJAS_KEY } from './useCajaQuery';
import { CLIENTES_KEY } from './useClientesQuery';
import { FIADOS_KEY } from './useFiadosQuery';
import { PRODUCTOS_KEY } from './useProductosQuery';
import { getVentas, getVenta, anularVenta } from '@/services/ventasService';

export const VENTAS_KEY = ['ventas'] as const;

export function useVentasQuery(filtros: VentasFiltros) {
  return useQuery<VentaListItem[]>({
    queryKey: [...VENTAS_KEY, filtros],
    queryFn: () => getVentas(filtros),
  });
}

export function useVentaDetalle(id: string | null) {
  return useQuery<VentaDetalle>({
    queryKey: [...VENTAS_KEY, 'detalle', id],
    queryFn: () => getVenta(id as string),
    enabled: id != null,
  });
}

export function useAnularVenta() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: AnularVentaForm & { id: string }) => anularVenta(id, payload),
    onSuccess: () => {
      // Anular repone stock, cambia la caja y puede anular una deuda.
      for (const queryKey of [VENTAS_KEY, PRODUCTOS_KEY, CAJAS_KEY, CLIENTES_KEY, FIADOS_KEY]) {
        qc.invalidateQueries({ queryKey });
      }
    },
  });
}
