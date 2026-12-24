import type { EstadoBoletas, NotaPendiente } from '@/types';
import api from './api';

export const getBoletas = async (): Promise<EstadoBoletas> => {
  const { data } = await api.get<EstadoBoletas>('/boletas');
  return data;
};

export const marcarNotaCredito = async ({ id, monto }: NotaPendiente): Promise<void> => {
  await api.post(`/boletas/${id}/nota-credito`, { monto });
};

export const emitirDeNuevo = async (id: string): Promise<void> => {
  await api.post(`/boletas/${id}/emitir-de-nuevo`);
};
