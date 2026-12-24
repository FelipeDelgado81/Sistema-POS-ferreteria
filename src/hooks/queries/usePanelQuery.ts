import { useQuery } from '@tanstack/react-query';
import type { PanelData } from '@/types';
import { getPanel } from '@/services/panelService';

export const PANEL_KEY = ['panel'] as const;

export function usePanelQuery() {
  return useQuery<PanelData>({
    queryKey: PANEL_KEY,
    queryFn: getPanel,
    // Las cifras cambian con cada venta: se piden al entrar y después cada minuto.
    staleTime: 0,
    refetchInterval: 60 * 1000,
  });
}
