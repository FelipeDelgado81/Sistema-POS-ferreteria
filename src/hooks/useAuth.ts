import { useQuery, useQueryClient } from '@tanstack/react-query';
import { extractError } from '@/lib/errores';
import { SESION_KEY } from '@/lib/queryClient';
import { cerrarSesion, getSesion, iniciarSesion } from '@/services/sesionService';

type LoginResult =
  | { success: true }
  | { success: false; error: string };

export function useAuth() {
  const qc = useQueryClient();
  const { data: user = null, isPending } = useQuery({
    queryKey: SESION_KEY,
    queryFn: getSesion,
    staleTime: Infinity,
  });

  const login = async (usuario: string, password: string): Promise<LoginResult> => {
    try {
      qc.setQueryData(SESION_KEY, await iniciarSesion(usuario, password));
      return { success: true };
    } catch (err) {
      return { success: false, error: extractError(err) };
    }
  };

  const logout = async () => {
    try {
      await cerrarSesion();
    } catch (err) {
      // La cookie seguiría sirviendo: no se puede decir que salió.
      window.alert(`No se pudo cerrar la sesión: ${extractError(err)}`);
      return;
    }
    // Sin sesión, PrivateRoute lleva al ingreso. Los demás datos se borran para
    // que no los vea quien entre después.
    qc.setQueryData(SESION_KEY, null);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESION_KEY[0] });
  };

  return {
    user,
    loading: isPending,
    login,
    logout,
    isAuthenticated: !!user,
    esAdmin: user?.rol === 'admin',
  };
}
