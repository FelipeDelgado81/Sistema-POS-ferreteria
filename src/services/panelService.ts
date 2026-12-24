import type { PanelData } from '@/types';
import api from './api';

export const getPanel = async (): Promise<PanelData> => {
  const { data } = await api.get<PanelData>('/panel');
  return data;
};
