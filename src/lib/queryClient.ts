import { QueryClient } from '@tanstack/react-query';

// Aquí se guarda el usuario que inició sesión (null si no hay).
export const SESION_KEY = ['sesion'] as const;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,   // 5 min — datos considerados frescos
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});
