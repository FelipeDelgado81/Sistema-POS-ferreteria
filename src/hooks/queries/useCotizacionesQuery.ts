import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { crearCotizacion, getCotizacion, getCotizaciones } from '@/services/cotizacionesService';
import type { Cotizacion, CotizacionesFiltros, CotizacionListItem } from '@/types';
import { PRODUCTOS_KEY } from './useProductosQuery';

export const COTIZACIONES_KEY = ['cotizaciones'] as const;

export function useCotizacionesQuery(filtros: CotizacionesFiltros) {
  return useQuery<CotizacionListItem[]>({
    queryKey: [...COTIZACIONES_KEY, filtros],
    queryFn: () => getCotizaciones(filtros),
    // Al escribir en el buscador no parpadea la lista.
    placeholderData: keepPreviousData,
    // Vencen solas y se anulan ventas: siempre se pregunta de nuevo.
    staleTime: 0,
  });
}

export function useCotizacion(id: string | null) {
  return useQuery<Cotizacion>({
    queryKey: [...COTIZACIONES_KEY, 'detalle', id],
    queryFn: () => getCotizacion(id as string),
    enabled: id != null,
    // Trae los precios de hoy: no sirven los guardados.
    staleTime: 0,
    gcTime: 0,
  });
}

export function useCrearCotizacion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: crearCotizacion,
    onSuccess: () => qc.invalidateQueries({ queryKey: COTIZACIONES_KEY }),
    // Pudo cambiar un precio: el carrito se actualiza con los productos.
    onError: () => qc.invalidateQueries({ queryKey: PRODUCTOS_KEY }),
  });
}
