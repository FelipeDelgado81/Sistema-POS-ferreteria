import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Impresora } from '@/types';
import {
  abrirCajon, getImpresora, getImpresorasDisponibles, getVistaPrevia, guardarImpresora, imprimirPrueba, imprimirVenta,
} from '@/services/impresoraService';

const IMPRESORA_KEY = ['impresora'] as const;

export const useImpresoraQuery = () => useQuery({ queryKey: IMPRESORA_KEY, queryFn: getImpresora });

export const useImpresorasDisponibles = () =>
  useQuery({ queryKey: ['impresoras-disponibles'], queryFn: getImpresorasDisponibles, retry: false });

export const useVistaPrevia = (impresora: Impresora) =>
  useQuery({
    queryKey: ['vista-previa', impresora],
    queryFn: () => getVistaPrevia(impresora),
    placeholderData: keepPreviousData,
    retry: false,
  });

export function useGuardarImpresora() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: guardarImpresora,
    onSuccess: (guardada) => qc.setQueryData(IMPRESORA_KEY, guardada),
  });
}

export const useImprimirPrueba = () => useMutation({ mutationFn: imprimirPrueba });
export const useAbrirCajon = () => useMutation({ mutationFn: abrirCajon });
export const useImprimirCopia = () => useMutation({ mutationFn: (id: string) => imprimirVenta(id, { copia: true }) });
