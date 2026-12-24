import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UsuarioForm } from '@/types';
import { createUsuario, getUsuarios, updateUsuario } from '@/services/usuariosService';

const USUARIOS_KEY = ['usuarios'] as const;

export function useUsuariosQuery() {
  return useQuery({ queryKey: USUARIOS_KEY, queryFn: getUsuarios });
}

// Sin `id` crea; con `id` edita.
export function useGuardarUsuario() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string | null; payload: UsuarioForm }) =>
      id ? updateUsuario(id, payload) : createUsuario(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: USUARIOS_KEY }),
  });
}
