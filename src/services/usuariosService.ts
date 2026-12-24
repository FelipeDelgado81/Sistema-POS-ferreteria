import type { Usuario, UsuarioForm } from '@/types';
import api from './api';

export const getUsuarios = async (): Promise<Usuario[]> => {
  const { data } = await api.get<Usuario[]>('/usuarios');
  return data;
};

export const createUsuario = async (payload: UsuarioForm): Promise<Usuario> => {
  const { data } = await api.post<Usuario>('/usuarios', payload);
  return data;
};

export const updateUsuario = async (id: string, payload: UsuarioForm): Promise<Usuario> => {
  const { data } = await api.put<Usuario>(`/usuarios/${id}`, payload);
  return data;
};
