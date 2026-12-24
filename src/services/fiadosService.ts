import type { Fiado, AbonoForm, CorregirAbonoForm } from '@/types';
import api from './api';

export const getFiadosCliente = async (clienteId: string): Promise<Fiado[]> => {
  const { data } = await api.get<Fiado[]>('/fiados', { params: { clienteId } });
  return data;
};

export const registrarAbono = async (fiadoId: string, payload: AbonoForm): Promise<Fiado> => {
  const { data } = await api.post<Fiado>(`/fiados/${fiadoId}/abonos`, payload);
  return data;
};

// Paga desde la deuda más antigua del cliente.
export const registrarAbonoCliente = async (clienteId: string, payload: AbonoForm): Promise<{ pagoId: string }> => {
  const { data } = await api.post<{ pagoId: string }>('/fiados/abonos', { clienteId, ...payload });
  return data;
};

export const corregirAbono = async (pagoId: string, payload: CorregirAbonoForm): Promise<{ pagoId: string | null }> => {
  const { data } = await api.post<{ pagoId: string | null }>(`/fiados/abonos/${pagoId}/corregir`, payload);
  return data;
};

export const getFiadosPendientes = async (): Promise<Fiado[]> => {
  const { data } = await api.get<Fiado[]>('/fiados', { params: { estado: 'pendiente' } });
  return data;
};
