import type { Cotizacion, CotizacionesFiltros, CotizacionListItem, CreateCotizacionPayload } from '@/types';
import api from './api';

export const crearCotizacion = async (payload: CreateCotizacionPayload): Promise<Cotizacion> => {
  const { data } = await api.post<Cotizacion>('/cotizaciones', payload);
  return data;
};

export const getCotizaciones = async ({ buscar, estado }: CotizacionesFiltros): Promise<CotizacionListItem[]> => {
  const { data } = await api.get<CotizacionListItem[]>('/cotizaciones', {
    params: { buscar: buscar || undefined, estado: estado || undefined },
  });
  return data;
};

export const getCotizacion = async (id: string): Promise<Cotizacion> => {
  const { data } = await api.get<Cotizacion>(`/cotizaciones/${id}`);
  return data;
};
