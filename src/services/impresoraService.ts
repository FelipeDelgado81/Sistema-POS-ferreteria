import type { Impresora, LineaTicket } from '@/types';
import api from './api';

// La primera vez del día, Windows puede demorarse varios segundos.
const CON_WINDOWS = { timeout: 25_000 };

export const getImpresora = async (): Promise<Impresora> => {
  const { data } = await api.get<Impresora>('/impresora');
  return data;
};

export const guardarImpresora = async (impresora: Impresora): Promise<Impresora> => {
  const { data } = await api.put<Impresora>('/impresora', impresora);
  return data;
};

export const getImpresorasDisponibles = async (): Promise<string[]> => {
  const { data } = await api.get<string[]>('/impresora/disponibles', CON_WINDOWS);
  return data;
};

export const getVistaPrevia = async (impresora: Impresora): Promise<LineaTicket[]> => {
  const { data } = await api.post<LineaTicket[]>('/impresora/vista-previa', impresora);
  return data;
};

export const imprimirPrueba = async (): Promise<void> => {
  await api.post('/impresora/prueba', {}, CON_WINDOWS);
};

export const abrirCajon = async (): Promise<void> => {
  await api.post('/impresora/cajon', {}, CON_WINDOWS);
};

// Al vender abre el cajón e imprime, según lo configurado. Una copia solo imprime.
export const imprimirVenta = async (id: string, opciones: { copia?: boolean } = {}): Promise<void> => {
  await api.post(`/impresora/ventas/${id}`, opciones, CON_WINDOWS);
};
