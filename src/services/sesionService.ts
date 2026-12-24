import { isAxiosError } from 'axios';
import type { AuthUser } from '@/types';
import api from './api';

// Devuelve null si nadie ha iniciado sesión.
export const getSesion = async (): Promise<AuthUser | null> => {
  try {
    const { data } = await api.get<AuthUser>('/sesion');
    return data;
  } catch (err) {
    if (isAxiosError(err) && err.response?.status === 401) return null;
    throw err;
  }
};

export const iniciarSesion = async (usuario: string, password: string): Promise<AuthUser> => {
  const { data } = await api.post<AuthUser>('/sesion', { usuario, password });
  return data;
};

export const cerrarSesion = async (): Promise<void> => {
  await api.delete('/sesion');
};
