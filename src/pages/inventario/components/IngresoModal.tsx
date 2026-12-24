import { useState } from 'react';
import { isAxiosError } from 'axios';
import { Search, Trash2 } from 'lucide-react';
import Modal from '@/components/shared/Modal';
import { useCreateIngreso } from '@/hooks/queries/useIngresosQuery';
import { useProveedoresQuery } from '@/hooks/queries/useProveedoresQuery';
import { cantidadEscrita, formatearCantidad, pasoCantidad, redondearCantidad } from '@/lib/cantidades';
import { extractError } from '@/lib/errores';
import { clp } from '@/lib/montos';
import { buscarPorCodigo, filtrarProductos } from '@/pages/ventas/buscarProductos';
import type { Producto } from '@/types';

const MAX_VISIBLES = 8;
const CAMPO = 'w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-orange-500 outline-none';
const ETIQUETA = 'block text-sm font-medium text-slate-700 mb-1';

// Se guarda el texto, para poder borrar el campo mientras se escribe.
interface Linea {
  producto: Producto;
  cantidad: string;
  costo: string;
}

const nuevaLinea = (producto: Producto): Linea => ({ producto, cantidad: '1', costo: String(producto.priceBuy) });

const lineaValida = ({ producto, cantidad, costo }: Linea) =>
  cantidadEscrita({ quantity: Number(cantidad), unidad: producto.unidad }) && costo !== '' && Number(costo) >= 0;

const totalLinea = ({ cantidad, costo }: Linea) => Math.round(Number(cantidad) * Number(costo));

const fechaDeHoy = () => {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
};

function mensajeError(err: unknown): string {
  if (isAxiosError(err) && !err.response) {
    return 'No hubo respuesta del servidor. Revisa los últimos ingresos antes de reintentar, para no registrarlo dos veces.';
  }
  return extractError(err);
}

interface IngresoModalProps {
  // El producto desde el que se abrió, si lo hay.
  producto?: Producto | null;
  // El proveedor desde el que se abrió, si lo hay.
  proveedorInicial?: string;
  productos: Producto[];
  onClose: () => void;
}

// Se monta al abrirlo, así cada factura parte con el formulario limpio.
export default function IngresoModal({ producto = null, proveedorInicial = '', productos, onClose }: IngresoModalProps) {
  const { data: proveedores = [], status: proveedoresEstado } = useProveedoresQuery();
  const crear = useCreateIngreso();

  const [proveedorId, setProveedorId] = useState(producto?.proveedorId ?? proveedorInicial);
  const [numeroDocumento, setNumeroDocumento] = useState('');
  const [fecha, setFecha] = useState(fechaDeHoy);
  const [notas, setNotas] = useState('');
  const [lineas, setLineas] = useState<Linea[]>(producto ? [nuevaLinea(producto)] : []);
  const [busqueda, setBusqueda] = useState('');

  const encontrados = busqueda.trim() ? filtrarProductos(productos, busqueda) : [];
  const total = lineas.reduce((suma, l) => suma + totalLinea(l), 0);
  const listo = proveedorId !== '' && fecha !== '' && lineas.length > 0 && lineas.every(lineaValida);

  const agregar = (elegido: Producto) => {
    setBusqueda('');
    if (!proveedorId && elegido.proveedorId) setProveedorId(elegido.proveedorId);
    const anterior = lineas.find((l) => l.producto.id === elegido.id);
    if (anterior) cambiar(elegido.id, { cantidad: String(redondearCantidad(Number(anterior.cantidad) + 1)) });
    else setLineas((prev) => [...prev, nuevaLinea(elegido)]);
  };

  const cambiar = (id: string, cambios: Partial<Linea>) =>
    setLineas((prev) => prev.map((l) => (l.producto.id === id ? { ...l, ...cambios } : l)));

  const handleBuscar = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    // El lector de códigos termina con Enter: no debe guardar la factura.
    e.preventDefault();
    const elegido = buscarPorCodigo(productos, busqueda) ?? (encontrados.length === 1 ? encontrados[0] : undefined);
    if (elegido) agregar(elegido);
  };

  const handleCerrar = () => {
    if (lineas.length > 1 && !window.confirm('¿Cerrar sin guardar esta factura?')) return;
    onClose();
  };

  const handleSubmit = (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!listo || crear.isPending) return;
    crear.mutate(
      {
        proveedorId,
        fecha,
        numeroDocumento: numeroDocumento.trim(),
        notas: notas.trim(),
        items: lineas.map((l) => ({
          productoId: l.producto.id,
          cantidad: Number(l.cantidad),
          costoUnitario: Number(l.costo),
        })),
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Modal isOpen ancho onClose={handleCerrar} title="Ingreso de Mercadería">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="ingreso-proveedor" className={ETIQUETA}>Proveedor</label>
            <select
              id="ingreso-proveedor"
              required
              value={proveedorId}
              onChange={(e) => setProveedorId(e.target.value)}
              className={CAMPO}
            >
              <option value="" disabled>
                {proveedoresEstado === 'pending' ? 'Cargando proveedores...' : 'Selecciona un proveedor'}
              </option>
              {proveedores.map((p) => (
                <option key={p.id} value={p.id}>{p.razonSocial}</option>
              ))}
            </select>
            {proveedoresEstado === 'error' && (
              <p className="mt-1 text-xs text-rose-600">No se pudieron cargar los proveedores.</p>
            )}
            {proveedoresEstado === 'success' && proveedores.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">No hay proveedores. Crea uno en la sección Proveedores.</p>
            )}
          </div>
          <div>
            <label htmlFor="ingreso-documento" className={ETIQUETA}>N° de factura (opcional)</label>
            <input
              id="ingreso-documento"
              type="text"
              value={numeroDocumento}
              onChange={(e) => setNumeroDocumento(e.target.value)}
              placeholder="Ej: F-001234"
              className={CAMPO}
            />
          </div>
          <div>
            <label htmlFor="ingreso-fecha" className={ETIQUETA}>Fecha</label>
            <input
              id="ingreso-fecha"
              required
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className={CAMPO}
            />
          </div>
        </div>

        <div className="relative">
          <label htmlFor="ingreso-buscar" className={ETIQUETA}>Agregar producto</label>
          <Search className="absolute left-3 top-9 w-4 h-4 text-slate-400" />
          <input
            id="ingreso-buscar"
            type="text"
            autoFocus
            autoComplete="off"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={handleBuscar}
            placeholder="Escanear el código o escribir el nombre"
            className={`${CAMPO} pl-9`}
          />
          {busqueda.trim() && (
            <div className="mt-1 border border-slate-200 rounded-lg divide-y divide-slate-100">
              {encontrados.slice(0, MAX_VISIBLES).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => agregar(p)}
                  className="w-full flex justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-orange-50"
                >
                  <span className="font-medium text-slate-800">{p.name}</span>
                  <span className="text-slate-500 font-mono text-xs">{p.code}</span>
                </button>
              ))}
              {encontrados.length === 0 && (
                <p className="px-3 py-2 text-sm text-slate-500">
                  Ningún producto coincide. Si es nuevo, créalo antes en Inventario.
                </p>
              )}
              {encontrados.length > MAX_VISIBLES && (
                <p className="px-3 py-2 text-xs text-slate-500">
                  Mostrando {MAX_VISIBLES} de {encontrados.length}. Escribe para acotar la lista.
                </p>
              )}
            </div>
          )}
        </div>

        {lineas.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500 border border-dashed border-slate-300 rounded-lg">
            Agrega los productos que trae la factura
          </p>
        ) : (
          <div className="border border-slate-200 rounded-lg">
            <p className="px-3 py-2 text-xs text-slate-500 border-b border-slate-200 bg-slate-50 rounded-t-lg">
              Escribe la cantidad y el costo unitario neto, sin IVA.
            </p>
            <ul className="divide-y divide-slate-100">
              {lineas.map((l) => {
                const { id, name, unidad, stock } = l.producto;
                return (
                  <li key={id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <div className="flex-1 min-w-40">
                      <p className="text-sm font-medium text-slate-800">{name}</p>
                      <p className="text-xs text-slate-500">
                        Stock: {formatearCantidad(stock, unidad)} →{' '}
                        {formatearCantidad(redondearCantidad(stock + Number(l.cantidad)), unidad)}
                      </p>
                    </div>
                    <input
                      type="number"
                      min={pasoCantidad(unidad)}
                      step={pasoCantidad(unidad)}
                      aria-label={`Cantidad de ${name}`}
                      value={l.cantidad}
                      onChange={(e) => cambiar(id, { cantidad: e.target.value })}
                      className={`${CAMPO} w-24!`}
                    />
                    <span className="text-slate-400 text-sm">× $</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`Costo de ${name}`}
                      value={l.costo}
                      onChange={(e) => cambiar(id, { costo: e.target.value })}
                      className={`${CAMPO} w-28!`}
                    />
                    <span className="w-24 text-right text-sm font-medium text-slate-800">{clp(totalLinea(l))}</span>
                    <button
                      type="button"
                      onClick={() => setLineas((prev) => prev.filter((x) => x.producto.id !== id))}
                      aria-label={`Quitar ${name}`}
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex justify-between px-3 py-2.5 border-t border-slate-200 bg-slate-50 rounded-b-lg text-sm">
              <span className="text-slate-600">Total neto: tiene que calzar con el de la factura</span>
              <span className="font-bold text-slate-900">{clp(total)}</span>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="ingreso-notas" className={ETIQUETA}>Notas (opcional)</label>
          <input
            id="ingreso-notas"
            type="text"
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            className={CAMPO}
          />
        </div>

        {crear.error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {mensajeError(crear.error)}
          </p>
        )}

        <div className="pt-2 flex gap-3">
          <button
            type="button"
            onClick={handleCerrar}
            className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 font-medium transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!listo || crear.isPending}
            className="flex-1 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {crear.isPending ? 'Guardando...' : 'Registrar ingreso'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
