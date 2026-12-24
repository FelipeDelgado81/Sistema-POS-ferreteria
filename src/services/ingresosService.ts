import type { CreateIngresoPayload, Ingreso } from '@/types';
import api from './api';

export const getIngresos = async (): Promise<Ingreso[]> => {
  const { data } = await api.get<Ingreso[]>('/ingresos');
  return data;
};

export const createIngreso = async (payload: CreateIngresoPayload): Promise<{ id: string }> => {
  const { data } = await api.post<{ id: string }>('/ingresos', payload);
  return data;
};
