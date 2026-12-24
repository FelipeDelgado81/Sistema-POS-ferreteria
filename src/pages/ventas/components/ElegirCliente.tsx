import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useClientesQuery, useCreateCliente } from '@/hooks/queries/useClientesQuery';
import { filtrarPorTexto } from '@/lib/busqueda';
import { extractError } from '@/lib/errores';
import { clp } from '@/lib/montos';
import type { Cliente } from '@/types';
import { CAMPO, PRINCIPAL, SECUNDARIO } from './estilos';

const MAX_VISIBLES = 30;

// Busca un cliente o lo crea ahí mismo.
export default function ElegirCliente({ onElegir }: { onElegir: (cliente: Cliente) => void }) {
  const [busqueda, setBusqueda] = useState('');
  const [creando, setCreando] = useState(false);

  return creando ? (
    <NuevoCliente nombreInicial={busqueda.trim()} onCancelar={() => setCreando(false)} onCreado={onElegir} />
  ) : (
    <ListaClientes busqueda={busqueda} setBusqueda={setBusqueda} onElegir={onElegir} onCrear={() => setCreando(true)} />
  );
}

interface ListaClientesProps {
  busqueda: string;
  setBusqueda: (texto: string) => void;
  onElegir: (cliente: Cliente) => void;
  onCrear: () => void;
}

function ListaClientes({ busqueda, setBusqueda, onElegir, onCrear }: ListaClientesProps) {
  const { data: clientes = [], isLoading, error } = useClientesQuery();
  const encontrados = filtrarPorTexto(clientes, busqueda, (c) => `${c.razonSocial} ${c.rut} ${c.telefono}`);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="fiado-buscar" className="block text-sm font-medium text-slate-700 mb-1">Buscar cliente</label>
        <input
          id="fiado-buscar"
          autoFocus
          type="text"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Nombre, RUT o teléfono"
          className={CAMPO}
        />
      </div>

      <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
        {encontrados.slice(0, MAX_VISIBLES).map((c) => (
          <button
            key={c.id}
            onClick={() => onElegir(c)}
            className="w-full flex justify-between gap-3 px-4 py-3 text-left hover:bg-amber-50 transition-colors"
          >
            <span>
              <span className="block font-medium text-slate-800">{c.razonSocial}</span>
              <span className="block text-xs text-slate-500">{[c.rut, c.telefono].filter(Boolean).join(' · ')}</span>
            </span>
            <span className={c.deuda > 0 ? 'text-sm font-medium text-amber-700' : 'text-sm text-slate-400'}>
              {c.deuda > 0 ? `Debe ${clp(c.deuda)}` : 'Sin deuda'}
            </span>
          </button>
        ))}
        {encontrados.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-slate-500">
            {isLoading
              ? 'Cargando clientes...'
              : error
                ? `No se pudieron cargar los clientes: ${extractError(error)}`
                : 'No hay clientes con ese nombre'}
          </p>
        )}
        {encontrados.length > MAX_VISIBLES && (
          <p className="px-4 py-3 text-center text-sm text-slate-500">
            Mostrando {MAX_VISIBLES} de {encontrados.length}. Escribe para acotar la lista.
          </p>
        )}
      </div>

      <button
        onClick={onCrear}
        className="w-full flex items-center justify-center gap-2 py-2.5 border border-slate-300 text-slate-700 font-medium rounded-lg hover:bg-slate-50 transition-colors"
      >
        <UserPlus className="w-4 h-4" />
        Crear cliente nuevo
      </button>
    </div>
  );
}

interface NuevoClienteProps {
  nombreInicial: string;
  onCancelar: () => void;
  onCreado: (cliente: Cliente) => void;
}

function NuevoCliente({ nombreInicial, onCancelar, onCreado }: NuevoClienteProps) {
  const [nombre, setNombre] = useState(nombreInicial);
  const [telefono, setTelefono] = useState('');
  const [rut, setRut] = useState('');
  const crear = useCreateCliente();

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    crear.mutate(
      { razonSocial: nombre.trim(), telefono: telefono.trim(), rut: rut.trim(), tipo: 'persona', email: '', direccion: '' },
      { onSuccess: onCreado },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="fiado-nombre" className="block text-sm font-medium text-slate-700 mb-1">Nombre</label>
        <input
          id="fiado-nombre"
          autoFocus
          required
          type="text"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          className={CAMPO}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="fiado-telefono" className="block text-sm font-medium text-slate-700 mb-1">Teléfono (opcional)</label>
          <input
            id="fiado-telefono"
            type="tel"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
            className={CAMPO}
          />
        </div>
        <div>
          <label htmlFor="fiado-rut" className="block text-sm font-medium text-slate-700 mb-1">RUT (opcional)</label>
          <input id="fiado-rut" type="text" value={rut} onChange={(e) => setRut(e.target.value)} className={CAMPO} />
        </div>
      </div>
      {crear.error && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {extractError(crear.error)}
        </p>
      )}
      <div className="flex gap-3">
        <button type="button" onClick={onCancelar} className={SECUNDARIO}>
          Volver
        </button>
        <button type="submit" disabled={crear.isPending || !nombre.trim()} className={PRINCIPAL}>
          {crear.isPending ? 'Creando...' : 'Crear y elegir'}
        </button>
      </div>
    </form>
  );
}
