import api from './api';

export const getAvisoRespaldo = async (): Promise<string | null> => {
  const { data } = await api.get<{ aviso: string | null }>('/respaldo');
  return data.aviso;
};
