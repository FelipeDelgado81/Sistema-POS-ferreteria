import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { AnularVentaForm, DevolucionForm, DevolucionMontos, VentaListItem, VentaDetalle, VentasFiltros } from '@/types';
import { CAJAS_KEY } from './useCajaQuery';
import { CLIENTES_KEY } from './useClientesQuery';
import { FIADOS_KEY } from './useFiadosQuery';
import { PRODUCTOS_KEY } from './useProductosQuery';
import { getVentas, getVenta, anularVenta, calcularDevolucion, devolverProductos } from '@/services/ventasService';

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

// Anular o devolver repone stock y cambia la caja, la deuda y los reportes.
function actualizarTodo(qc: QueryClient) {
  for (const queryKey of [VENTAS_KEY, PRODUCTOS_KEY, CAJAS_KEY, CLIENTES_KEY, FIADOS_KEY]) {
    qc.invalidateQueries({ queryKey });
  }
}

const CALCULO_KEY = ['calculo-devolucion'];

export function useCalculoDevolucion(id: string, payload: DevolucionForm, enabled: boolean) {
  return useQuery<DevolucionMontos>({
    queryKey: [...CALCULO_KEY, id, payload],
    queryFn: () => calcularDevolucion(id, payload),
    enabled,
    // Depende de lo que ya se devolvió o abonó: no sirve uno guardado.
    gcTime: 0,
    retry: false,
  });
}

export function useDevolverProductos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: DevolucionForm & { id: string }) => devolverProductos(id, payload),
    onSuccess: () => actualizarTodo(qc),
    // Los montos pudieron cambiar.
    onError: () => qc.invalidateQueries({ queryKey: CALCULO_KEY }),
  });
}

export function useAnularVenta() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: AnularVentaForm & { id: string }) => anularVenta(id, payload),
    onSuccess: () => actualizarTodo(qc),
  });
}
