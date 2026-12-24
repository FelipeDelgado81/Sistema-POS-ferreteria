import { useState } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import {
  useGuardarImpresora, useImpresoraQuery, useImpresorasDisponibles, useImprimirPrueba,
} from '@/hooks/queries/useImpresoraQuery';
import { extractError } from '@/lib/errores';
import type { Impresora } from '@/types';
import VistaPrevia from './VistaPrevia';

const LABEL = 'block text-sm font-medium text-slate-700 mb-1';
const CAMPO = 'w-full border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500';

const PAPEL = [{ ancho: 48, nombre: '80 mm' }, { ancho: 32, nombre: '58 mm' }] as const;

const OPCIONES = [
  { campo: 'alVender', nombre: 'Imprimir el ticket al terminar cada venta', ayuda: 'Si no, se imprime solo desde el Historial.' },
  { campo: 'cajon', nombre: 'Hay un cajón conectado a la impresora', ayuda: 'Se abre solo cuando la venta lleva efectivo.' },
  { campo: 'sinTildes', nombre: 'Imprimir sin tildes', ayuda: 'Márcalo solo si en la prueba salen letras raras en vez de tildes o eñes.' },
] as const;

function Formulario({ guardada }: { guardada: Impresora }) {
  const disponibles = useImpresorasDisponibles();
  const guardar = useGuardarImpresora();
  const prueba = useImprimirPrueba();
  const [form, setForm] = useState(guardada);
  const cambiar = (cambios: Partial<Impresora>) => {
    guardar.reset();
    prueba.reset();
    setForm((prev) => ({ ...prev, ...cambios }));
  };

  const nombres = disponibles.data ?? [];
  const sinGuardar = (Object.keys(form) as (keyof Impresora)[]).some((campo) => form[campo] !== guardada[campo]);
  const error = guardar.error ?? prueba.error ?? disponibles.error;

  return (
    <div className="grid gap-6 lg:grid-cols-2 items-start">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          guardar.mutate(form, { onSuccess: setForm });
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5"
      >
        <div>
          <label htmlFor="impresora" className={LABEL}>Impresora</label>
          <select
            id="impresora"
            value={form.nombre ?? ''}
            onChange={(e) => cambiar({ nombre: e.target.value || null })}
            className={CAMPO}
          >
            <option value="">Ninguna: no imprimir tickets</option>
            {form.nombre && !nombres.includes(form.nombre) && <option value={form.nombre}>{form.nombre}</option>}
            {nombres.map((nombre) => <option key={nombre} value={nombre}>{nombre}</option>)}
          </select>
          <p className="mt-1 text-sm text-slate-500">
            Aparecen las impresoras instaladas en este computador. Elige la de tickets, no la de hojas.
          </p>
        </div>

        <fieldset>
          <legend className={LABEL}>Ancho del papel</legend>
          <div className="flex gap-6">
            {PAPEL.map(({ ancho, nombre }) => (
              <label key={ancho} className="flex items-center gap-2 text-slate-700">
                <input type="radio" name="ancho" checked={form.ancho === ancho} onChange={() => cambiar({ ancho })} />
                {nombre}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-3">
          {OPCIONES.map(({ campo, nombre, ayuda }) => (
            <label key={campo} className="flex items-start gap-3 text-slate-700">
              <input
                type="checkbox"
                checked={form[campo]}
                onChange={(e) => cambiar({ [campo]: e.target.checked })}
                className="mt-1"
              />
              <span>
                {nombre}
                <span className="block text-sm text-slate-500">{ayuda}</span>
              </span>
            </label>
          ))}
        </div>

        <div>
          <label htmlFor="encabezado" className={LABEL}>Nombre y datos de la ferretería</label>
          <textarea
            id="encabezado" rows={3} required maxLength={500} value={form.encabezado}
            onChange={(e) => cambiar({ encabezado: e.target.value })}
            className={CAMPO}
          />
          <p className="mt-1 text-sm text-slate-500">La primera línea sale en grande. Abajo puedes poner dirección y teléfono.</p>
        </div>

        <div>
          <label htmlFor="pie" className={LABEL}>Texto al final</label>
          <textarea
            id="pie" rows={2} maxLength={500} value={form.pie}
            onChange={(e) => cambiar({ pie: e.target.value })}
            className={CAMPO}
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {extractError(error)}
          </p>
        )}
        {prueba.isSuccess && (
          <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            Prueba enviada. Revisa que se lea bien, que el papel se corte y que el cajón se abra.
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="submit"
            disabled={!sinGuardar || guardar.isPending}
            className="flex-1 bg-orange-600 hover:bg-orange-700 disabled:bg-slate-300 text-white px-4 py-2.5 rounded-lg font-medium transition-colors"
          >
            Guardar
          </button>
          <button
            type="button"
            onClick={() => prueba.mutate()}
            disabled={!guardada.nombre || sinGuardar || prueba.isPending}
            className="flex-1 flex items-center justify-center gap-2 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 px-4 py-2.5 rounded-lg font-medium transition-colors"
          >
            <Printer className="w-4 h-4" />
            Imprimir una prueba
          </button>
        </div>
      </form>

      <VistaPrevia impresora={form} />
    </div>
  );
}

export default function ImpresoraPage() {
  const { data, error } = useImpresoraQuery();
  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Impresora</h1>
        <p className="text-slate-500">El ticket de cada venta y el cajón del dinero</p>
      </div>
      {error && <p role="alert" className="text-rose-600">{extractError(error)}</p>}
      {data && <Formulario guardada={data} />}
    </div>
  );
}
