import { useState } from 'react';
import { Pencil, UserPlus } from 'lucide-react';
import Modal from '@/components/shared/Modal';
import { useGuardarUsuario, useUsuariosQuery } from '@/hooks/queries/useUsuariosQuery';
import { extractError } from '@/lib/errores';
import { cn } from '@/lib/utils';
import type { Rol, Usuario, UsuarioForm } from '@/types';

const VACIO: UsuarioForm = { nombre: '', usuario: '', rol: 'seller', password: '', activo: true };
const ROL_LABEL: Record<Rol, string> = { admin: 'Administrador', seller: 'Vendedor' };

const LABEL = 'block text-sm font-medium text-slate-700 mb-1';
const INPUT =
  'w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-slate-100 disabled:text-slate-500';

export default function Usuarios() {
  const { data: usuarios = [], isLoading, error } = useUsuariosQuery();
  const guardar = useGuardarUsuario();
  const [abierto, setAbierto] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [form, setForm] = useState<UsuarioForm>(VACIO);

  const abrir = (u?: Usuario) => {
    guardar.reset();
    setEditandoId(u?.id ?? null);
    setForm(u ? { nombre: u.nombre, usuario: u.usuario, rol: u.rol, password: '', activo: u.activo } : VACIO);
    setAbierto(true);
  };

  const cambiar = (cambios: Partial<UsuarioForm>) => setForm((prev) => ({ ...prev, ...cambios }));

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    guardar.mutate({ id: editandoId, payload: form }, { onSuccess: () => setAbierto(false) });
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Usuarios</h1>
          <p className="text-slate-500">Un usuario por persona, para saber quién hizo cada venta</p>
        </div>
        <button
          onClick={() => abrir()}
          className="flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-4 py-2 rounded-lg font-medium transition-colors shadow-sm"
        >
          <UserPlus className="w-4 h-4" />
          Nuevo Usuario
        </button>
      </div>

      {error && (
        <p className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          {extractError(error)}
        </p>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-6 py-3 font-semibold">Nombre</th>
              <th className="px-6 py-3 font-semibold">Usuario</th>
              <th className="px-6 py-3 font-semibold">Rol</th>
              <th className="px-6 py-3 font-semibold">Estado</th>
              <th className="px-6 py-3 font-semibold text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading && (
              <tr>
                <td colSpan={5} className="px-6 py-8 text-center text-slate-500">Cargando…</td>
              </tr>
            )}
            {usuarios.map((u) => (
              <tr key={u.id}>
                <td className="px-6 py-4 font-medium text-slate-900">{u.nombre}</td>
                <td className="px-6 py-4 text-slate-600">{u.usuario}</td>
                <td className="px-6 py-4 text-slate-600">{ROL_LABEL[u.rol]}</td>
                <td className="px-6 py-4">
                  <span
                    className={cn(
                      'px-2 py-1 rounded-full text-xs font-medium',
                      u.activo ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500',
                    )}
                  >
                    {u.activo ? 'Activo' : 'Desactivado'}
                  </span>
                </td>
                <td className="px-6 py-4 text-right">
                  <button
                    onClick={() => abrir(u)}
                    aria-label={`Editar ${u.nombre}`}
                    title="Editar"
                    className="p-1.5 text-slate-400 hover:text-orange-600 rounded-lg transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        isOpen={abierto}
        onClose={() => setAbierto(false)}
        title={editandoId ? 'Editar Usuario' : 'Nuevo Usuario'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {guardar.error && (
            <p role="alert" className="text-sm text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {extractError(guardar.error)}
            </p>
          )}
          <div>
            <label htmlFor="nombre" className={LABEL}>Nombre</label>
            <input
              id="nombre"
              required
              autoFocus
              value={form.nombre}
              onChange={(e) => cambiar({ nombre: e.target.value })}
              className={INPUT}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="usuario" className={LABEL}>Usuario</label>
              <input
                id="usuario"
                required
                disabled={editandoId !== null}
                autoComplete="off"
                autoCapitalize="none"
                value={form.usuario}
                onChange={(e) => cambiar({ usuario: e.target.value })}
                className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="rol" className={LABEL}>Rol</label>
              <select
                id="rol"
                value={form.rol}
                onChange={(e) => cambiar({ rol: e.target.value as Rol })}
                className={INPUT}
              >
                <option value="seller">Vendedor</option>
                <option value="admin">Administrador</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="password" className={LABEL}>
              {editandoId ? 'Contraseña nueva' : 'Contraseña'}
            </label>
            <input
              id="password"
              type="password"
              required={!editandoId}
              minLength={8}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => cambiar({ password: e.target.value })}
              className={INPUT}
            />
            <p className="text-xs text-slate-500 mt-1">
              {editandoId ? 'Déjala vacía para no cambiarla.' : 'Al menos 8 caracteres.'}
            </p>
          </div>
          {editandoId && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.activo}
                onChange={(e) => cambiar({ activo: e.target.checked })}
              />
              Puede entrar al sistema
            </label>
          )}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setAbierto(false)}
              className="flex-1 py-2 px-4 bg-white border border-slate-300 text-slate-700 font-medium rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardar.isPending}
              className="flex-1 py-2 px-4 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium rounded-lg transition-colors"
            >
              {guardar.isPending ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
