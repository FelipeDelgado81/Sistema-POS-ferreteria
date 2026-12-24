import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  CajaActual,
  CierreCaja,
  AbrirCajaForm,
  MovimientoCajaForm,
  CerrarCajaForm,
} from '@/types';
import {
  getCajaActual,
  getCajaDetalle,
  getCajaPendiente,
  getCierresCaja,
  abrirCaja,
  registrarMovimiento,
  cerrarCaja,
  reabrirCaja,
} from '@/services/cajaService';

export const CAJAS_KEY = ['caja'] as const;
export const CAJA_KEY = [...CAJAS_KEY, 'actual'] as const;

export function useCajaActual() {
  return useQuery<CajaActual | null>({
    queryKey: CAJA_KEY,
    queryFn: getCajaActual,
  });
}

// Una caja de otro día que nadie cerró.
export function useCajaPendiente() {
  return useQuery<CajaActual | null>({
    queryKey: [...CAJAS_KEY, 'pendiente'],
    queryFn: getCajaPendiente,
  });
}

export function useCierresCaja() {
  return useQuery<CierreCaja[]>({
    queryKey: [...CAJAS_KEY, 'cierres'],
    queryFn: getCierresCaja,
  });
}

export function useCajaDetalle(id: string) {
  return useQuery<CajaActual>({
    queryKey: [...CAJAS_KEY, 'detalle', id],
    queryFn: () => getCajaDetalle(id),
  });
}

export function useAbrirCaja() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: AbrirCajaForm) => abrirCaja(payload),
    onSuccess: (caja) => qc.setQueryData(CAJA_KEY, caja),
  });
}

export function useRegistrarMovimiento() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: MovimientoCajaForm) => registrarMovimiento(payload),
    onSuccess: (caja) => qc.setQueryData(CAJA_KEY, caja),
  });
}

// Cerrar o reabrir también cambia la caja pendiente y la lista de cierres.
export function useCerrarCaja() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CerrarCajaForm) => cerrarCaja(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: CAJAS_KEY }),
  });
}

export function useReabrirCaja() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => reabrirCaja(),
    onSuccess: () => qc.invalidateQueries({ queryKey: CAJAS_KEY }),
  });
}
