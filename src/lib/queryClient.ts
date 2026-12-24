import { QueryClient } from '@tanstack/react-query';

// Aquí se guarda el usuario que inició sesión (null si no hay).
export const SESION_KEY = ['sesion'] as const;

// Deja la app sin sesión ni datos de quien estaba, para que no los vea quien entre después.
// También lo último que se guardó: ahí puede haber una contraseña.
export function olvidarSesion(qc: QueryClient) {
  qc.setQueryData(SESION_KEY, null);
  qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESION_KEY[0] });
  qc.getMutationCache().clear();
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,   // 5 min — datos considerados frescos
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});
