import { useState, useRef, useEffect } from 'react';
import { Search, ShoppingCart, Trash2, Printer, CreditCard, Banknote, Clock, Landmark, Split, Percent, CheckCircle2, AlertCircle } from 'lucide-react';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import { PRODUCTOS_KEY, useProductosQuery } from '@/hooks/queries/useProductosQuery';
import { useAuth } from '@/hooks/useAuth';
import { CAJA_KEY } from '@/hooks/queries/useCajaQuery';
import { CLIENTES_KEY } from '@/hooks/queries/useClientesQuery';
import { FIADOS_KEY } from '@/hooks/queries/useFiadosQuery';
import { COTIZACIONES_KEY } from '@/hooks/queries/useCotizacionesQuery';
import { VENTAS_KEY } from '@/hooks/queries/useVentasQuery';
import { UNIDADES, cantidadEscrita, formatearCantidad, numeroCantidad, redondearCantidad } from '@/lib/cantidades';
import { clp, montoDescuento, redondearEfectivo } from '@/lib/montos';
import { buscarPorCodigo, filtrarProductos } from './buscarProductos';
import { baseDescuento, lineasEnVenta, precioDeHoy, totalDeLineas } from './carritoCotizado';
import AvisoCotizacion from './components/AvisoCotizacion';
import CantidadInput from './components/CantidadInput';
import CotizacionModal from './components/CotizacionModal';
import DescuentoModal from './components/DescuentoModal';
import EfectivoModal from './components/EfectivoModal';
import FiadoModal from './components/FiadoModal';
import MixtoModal from './components/MixtoModal';
import TransferenciaModal from './components/TransferenciaModal';
import { useCarrito } from './hooks/useCarrito';
import { extractError } from '@/lib/errores';
import { imprimirVenta } from '@/services/impresoraService';
import { createVenta } from '@/services/ventasService';
import type { Cliente, Descuento, Producto, CartItem, MedioPago } from '@/types';

// Dibujar miles de botones haría lenta la pantalla en cada tecla.
const MAX_VISIBLES = 60;

// Lleva más de lo que figura y nadie ha dicho que el producto está.
const faltaConfirmar = (item: CartItem) => item.quantity > item.stock && !item.sinStock;

export default function POS() {
  const qc = useQueryClient();
  const { esAdmin } = useAuth();
  const { data: allProductos = [], isLoading: loadingProductos, isError } = useProductosQuery();
  // Primero lo que figura con stock. Lo demás también se puede vender, si está en el estante.
  const activos = allProductos.filter((p) => p.active);
  const productos = [...activos.filter((p) => p.stock > 0), ...activos.filter((p) => p.stock <= 0)];

  const {
    items: cartItems, setItems: setCart, priceType, setPriceType, descuento, setDescuento, cotizacion, soltarCotizacion,
  } = useCarrito();
  // Los precios del carrito siguen a los productos cuando estos se actualizan.
  const cart = cartItems.map((item) => ({
    ...(allProductos.find((p) => p.id === item.id) ?? item),
    quantity: item.quantity,
    sinStock: item.sinStock,
  }));
  const [searchTerm, setSearchTerm] = useState('');
  const encontrados = filtrarProductos(productos, searchTerm);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [modal, setModal] = useState<'efectivo' | 'mixto' | 'transferencia' | 'fiado' | 'descuento' | 'cotizacion' | null>(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (isError) setErrorMessage('Error al cargar productos');
  }, [isError]);

  useEffect(() => {
    if (searchInputRef.current) searchInputRef.current.focus();
  }, []);

  const handleSearch = (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;

    // Solo un código exacto agrega directo. Por nombre se elige de la lista.
    const product = buscarPorCodigo(activos, searchTerm);

    if (product) {
      elegirProducto(product);
    } else if (encontrados.length === 0) {
      setErrorMessage('Producto no encontrado');
      setTimeout(() => setErrorMessage(''), 2500);
    }
  };

  const elegirProducto = (product: Producto) => {
    addToCart(product);
    setSearchTerm('');
    searchInputRef.current?.focus();
  };

  const addToCart = (product: Producto) => {
    const enCarrito = cartItems.find((item) => item.id === product.id);
    // De un rollo puede quedar menos de un metro: parte con lo que hay.
    const primera = product.stock > 0 ? Math.min(1, product.stock) : 1;
    const cantidad = enCarrito ? redondearCantidad(enCarrito.quantity + 1) : primera;
    if (enCarrito) updateQuantity(product.id, cantidad);
    else setCart((prev) => [...prev, { ...product, quantity: cantidad }]);
  };

  const removeFromCart = (id: string) => setCart((prev) => prev.filter((item) => item.id !== id));

  const confirmarSinStock = (id: string) =>
    setCart((prev) => prev.map((item) => (item.id === id ? { ...item, sinStock: true } : item)));

  const updateQuantity = (id: string, quantity: number) =>
    setCart((prev) => prev.map((item) => (item.id === id ? { ...item, quantity } : item)));

  const lineasDe = (item: CartItem) => lineasEnVenta(item, item.quantity, priceType, cotizacion);
  // Lo que costaría agregar uno más.
  const precioDe = (p: Producto) => {
    const yaLleva = cart.find((item) => item.id === p.id)?.quantity ?? 0;
    return lineasEnVenta(p, yaLleva + 1, priceType, cotizacion).at(-1)!.precio;
  };

  const lineas = cart.flatMap(lineasDe);
  const subtotal = totalDeLineas(lineas);
  const completo = cart.length > 0 && !processing && cart.every(cantidadEscrita) && lineas.every((l) => l.precio > 0);
  const sePuedeCobrar = completo && !cart.some(faltaConfirmar);

  const descontar = (d: Descuento) => montoDescuento(baseDescuento(lineas, d, priceType, cotizacion), d.tipo, d.valor);
  const soloLoCotizado = baseDescuento(lineas, descuento, priceType, cotizacion) < subtotal;
  const discountAmount = descontar(descuento);
  const total = subtotal - discountAmount;
  const tipoPrecio = priceType === 'retail' ? 'minorista' : 'mayorista';

  const processSale = async (
    medioPago: MedioPago,
    { cliente, ...pago }: { montoRecibido?: number; montoTarjeta?: number; cliente?: Cliente } = {},
  ) => {
    setProcessing(true);
    try {
      const items = cart.map((item) => ({
        productoId: item.id,
        cantidad: item.quantity,
        ...(item.sinStock && { sinStock: true }),
      }));

      const { id } = await createVenta({
        items,
        medioPago,
        tipoPrecio,
        totalEsperado: total,
        descuentoTipo: descuento.tipo,
        descuentoValor: descuento.valor,
        ...pago,
        clienteId: cliente?.id ?? cotizacion?.clienteId ?? undefined,
        cotizacionId: cotizacion?.id,
      });

      // Sin esperar: la venta ya está hecha, y se puede seguir atendiendo mientras imprime.
      imprimirVenta(id).catch((err) => {
        setSuccessMessage('');
        setErrorMessage(
          `La venta quedó guardada, pero no salió el ticket o no se abrió el cajón. ${extractError(err)}`,
        );
        setTimeout(() => setErrorMessage(''), 8000);
      });

      setCart(() => []);
      setModal(null);
      // Lo que pagó el cliente: solo se redondea la parte en efectivo.
      const tarjeta = pago.montoTarjeta ?? 0;
      const cobrado =
        medioPago === 'efectivo' || medioPago === 'mixto' ? tarjeta + redondearEfectivo(total - tarjeta) : total;
      setSuccessMessage(
        `Venta por ${clp(cobrado)} completada (${MEDIO_LABEL[medioPago]}${cliente ? ` a ${cliente.razonSocial}` : ''}).`
      );
      setTimeout(() => setSuccessMessage(''), 3500);
    } catch (err) {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data?.error ?? err.message)
        : 'Error al procesar la venta';
      setErrorMessage(msg);
      setTimeout(() => setErrorMessage(''), 4000);
    } finally {
      // También al fallar: pudo cambiar el precio o el stock.
      for (const queryKey of [PRODUCTOS_KEY, VENTAS_KEY, CAJA_KEY, CLIENTES_KEY, FIADOS_KEY, COTIZACIONES_KEY]) {
        qc.invalidateQueries({ queryKey });
      }
      setProcessing(false);
    }
  };

  // Sin lista de dependencias: el atajo siempre usa el carrito y el total del momento.
  useEffect(() => {
    const atajos = (e: KeyboardEvent) => {
      if (e.key !== 'F8' && e.key !== 'F9') return;
      e.preventDefault();
      if (e.repeat || modal || !sePuedeCobrar) return;
      if (e.key === 'F8') setModal('efectivo');
      else processSale('tarjeta');
    };
    window.addEventListener('keydown', atajos);
    return () => window.removeEventListener('keydown', atajos);
  });

  return (
    <div className="h-[calc(100vh-6rem)] flex flex-col lg:flex-row gap-6 animate-in fade-in duration-500 relative">

      {successMessage && (
        <div className="fixed top-4 right-4 z-60 bg-emerald-100 text-emerald-800 border border-emerald-200 px-4 py-3 rounded-lg shadow-lg flex items-center gap-3 animate-in slide-in-from-top-4">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span className="font-medium">{successMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="fixed top-4 right-4 z-60 bg-rose-100 text-rose-800 border border-rose-200 px-4 py-3 rounded-lg shadow-lg flex items-center gap-3 animate-in slide-in-from-top-4">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <span className="font-medium">{errorMessage}</span>
        </div>
      )}

      {/* LEFT PANEL */}
      <div className="flex-1 flex flex-col gap-4">
        <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
          <form onSubmit={handleSearch} className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-orange-500 w-5 h-5" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Escanear código de barras o escribir el nombre para elegir..."
              className="w-full pl-12 pr-4 py-4 bg-slate-50 border-2 border-slate-200 rounded-lg focus:outline-none focus:border-orange-500 focus:bg-white transition-colors text-lg font-medium"
            />
          </form>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 flex-1 overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
            <h2 className="font-semibold text-slate-800">Búsqueda rápida</h2>
            <div className="flex bg-slate-200 p-1 rounded-lg">
              <button
                onClick={() => setPriceType('retail')}
                className={cn(
                  'px-3 py-1 text-sm font-medium rounded-md transition-colors',
                  priceType === 'retail' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                )}
              >
                Detalle
              </button>
              <button
                onClick={() => setPriceType('wholesale')}
                className={cn(
                  'px-3 py-1 text-sm font-medium rounded-md transition-colors',
                  priceType === 'wholesale' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                )}
              >
                Mayorista
              </button>
            </div>
          </div>

          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 overflow-y-auto">
            {loadingProductos ? (
              <div className="col-span-full flex items-center justify-center py-16 text-slate-400">
                Cargando productos...
              </div>
            ) : productos.length === 0 ? (
              <div className="col-span-full flex items-center justify-center py-16 text-slate-400">
                Todavía no hay productos
              </div>
            ) : encontrados.length === 0 ? (
              <div className="col-span-full flex items-center justify-center py-16 text-slate-400">
                Ningún producto coincide con la búsqueda
              </div>
            ) : (
              encontrados.slice(0, MAX_VISIBLES).map((product) => (
                <button
                  key={product.id}
                  onClick={() => elegirProducto(product)}
                  className="flex flex-col items-center justify-center p-4 border border-slate-200 rounded-xl hover:border-orange-500 hover:bg-orange-50/50 transition-all text-center h-32 active:scale-95"
                >
                  <span className="font-medium text-slate-800 text-sm line-clamp-2 mb-2">{product.name}</span>
                  <span className="font-bold text-orange-600">
                    {precioDe(product) > 0 ? `$${precioDe(product).toLocaleString('es-CL')}` : 'Sin precio'}
                  </span>
                  <span className={cn('text-xs mt-1', product.stock > 0 ? 'text-slate-400' : 'text-amber-700')}>
                    {product.stock > 0 ? `Stock: ${formatearCantidad(product.stock, product.unidad)}` : 'Sin stock'}
                  </span>
                </button>
              ))
            )}
            {encontrados.length > MAX_VISIBLES && (
              <p className="col-span-full text-center text-sm text-slate-500">
                Mostrando {MAX_VISIBLES} de {encontrados.length}. Escribe para acotar la lista.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT PANEL */}
      <div className="w-full lg:w-100 xl:w-112.5 flex flex-col bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden shrink-0">
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <ShoppingCart className="w-5 h-5 text-orange-500" />
            Carrito de Venta
          </div>
          {cart.length > 0 && (
            <span className="bg-orange-100 text-orange-800 text-xs font-bold px-2 py-1 rounded-full">
              {cart.length} {cart.length === 1 ? 'producto' : 'productos'}
            </span>
          )}
        </div>

        {cotizacion && <AvisoCotizacion cotizacion={cotizacion} onSoltar={soltarCotizacion} />}

        <div className="flex-1 overflow-y-auto p-4">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-4">
              <ShoppingCart className="w-16 h-16 opacity-20" />
              <p>El carrito está vacío</p>
            </div>
          ) : (
            <div className="space-y-3">
              {cart.map((item) => {
                const partes = lineasDe(item);
                const itemPrice = partes[0].precio;
                const hoy = precioDeHoy(item, priceType);
                const cotizado = cotizacion?.priceType === priceType ? cotizacion.cotizados[item.id]?.precio : undefined;
                return (
                  <div key={item.id} className="flex gap-3 p-3 border border-slate-100 rounded-lg bg-slate-50/50">
                    <div className="flex-1 min-w-0">
                      <h4 className="font-medium text-slate-800 text-sm truncate">{item.name}</h4>
                      <div className="text-orange-600 font-semibold text-sm mt-1">
                        ${itemPrice.toLocaleString('es-CL')}
                        {item.unidad !== 'unidad' && ` por ${UNIDADES[item.unidad].nombre.toLowerCase()}`}
                      </div>
                      {partes.length > 1 && (
                        <p className="text-amber-700 text-xs mt-0.5">
                          {`${numeroCantidad(partes[0].cantidad)} a ${clp(partes[0].precio)} cotizado y ${numeroCantidad(partes[1].cantidad)} a ${clp(hoy)}`}
                        </p>
                      )}
                      {partes.length === 1 && cotizado !== undefined && cotizado !== hoy && (
                        <p className="text-amber-700 text-xs mt-0.5">
                          {itemPrice === cotizado ? `Precio cotizado. Hoy vale ${clp(hoy)}` : `Se cotizó a ${clp(cotizado)}`}
                        </p>
                      )}
                      {item.quantity !== 1 && (
                        <div className="text-slate-500 text-xs mt-0.5">
                          Total: {clp(totalDeLineas(partes))}
                        </div>
                      )}
                      {partes.some((parte) => parte.precio <= 0) && (
                        <p className="text-rose-600 text-xs mt-0.5">
                          No tiene precio {priceType === 'retail' ? 'de venta' : 'mayorista'}
                        </p>
                      )}
                      {!cantidadEscrita(item) ? (
                        <p className="text-rose-600 text-xs mt-0.5">
                          {item.unidad === 'unidad' ? 'Escribe una cantidad entera' : 'Escribe una cantidad, con hasta 3 decimales'}
                        </p>
                      ) : (
                        faltaConfirmar(item) && (
                          <div className="mt-1 text-xs text-amber-800">
                            <p>
                              {item.stock > 0
                                ? `En el sistema figuran solo ${formatearCantidad(item.stock, item.unidad)}.`
                                : 'En el sistema figura sin stock.'}
                            </p>
                            <button
                              onClick={() => confirmarSinStock(item.id)}
                              className="mt-1 px-2 py-1 border border-amber-300 bg-amber-50 hover:bg-amber-100 rounded-md font-medium"
                            >
                              Está aquí, vender igual
                            </button>
                          </div>
                        )
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <button
                        onClick={() => removeFromCart(item.id)}
                        aria-label={`Quitar ${item.name}`}
                        className="text-slate-400 hover:text-red-500 transition-colors p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <CantidadInput item={item} onChange={(cantidad) => updateQuantity(item.id, cantidad)} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 bg-slate-50 p-4">
          <div className="space-y-2 mb-4 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>${subtotal.toLocaleString('es-CL')}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span>
                  {'Descuento'}
                  {descuento.tipo === 'percent' && ` ${descuento.valor.toLocaleString('es-CL')}%`}
                  {soloLoCotizado && ' de lo cotizado'}
                </span>
                <span>-${discountAmount.toLocaleString('es-CL')}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-xl text-slate-900 pt-2 border-t border-slate-200">
              <span>Total</span>
              <span className="text-orange-600">${total.toLocaleString('es-CL')}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <button
              onClick={() => setModal('efectivo')}
              disabled={!sePuedeCobrar}
              className="flex flex-col items-center justify-center gap-2 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Banknote className="w-6 h-6" />
              Efectivo (F8)
            </button>
            <button
              onClick={() => processSale('tarjeta')}
              disabled={!sePuedeCobrar}
              className="flex flex-col items-center justify-center gap-2 py-3 bg-blue-500 hover:bg-blue-600 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CreditCard className="w-6 h-6" />
              Tarjeta (F9)
            </button>
            <button
              onClick={() => setModal('transferencia')}
              disabled={!sePuedeCobrar}
              className="flex items-center justify-center gap-2 py-3 bg-violet-600 hover:bg-violet-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Landmark className="w-5 h-5" />
              Transferencia
            </button>
            <button
              onClick={() => setModal('fiado')}
              disabled={!sePuedeCobrar || total === 0}
              className="flex items-center justify-center gap-2 py-3 bg-slate-700 hover:bg-slate-800 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Clock className="w-5 h-5" />
              Fiado
            </button>
            <button
              onClick={() => setModal('mixto')}
              disabled={!sePuedeCobrar || total === 0}
              className="col-span-2 flex items-center justify-center gap-2 py-3 bg-teal-600 hover:bg-teal-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Split className="w-5 h-5" />
              Efectivo + tarjeta
            </button>
          </div>

          <div className="flex gap-2">
            {esAdmin && (
              <button
                onClick={() => setModal('descuento')}
                disabled={!sePuedeCobrar}
                className="flex-1 flex items-center justify-center gap-2 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Percent className="w-4 h-4" />
                Descuento
              </button>
            )}
            <button
              onClick={() => setModal('cotizacion')}
              disabled={!completo || cotizacion !== null}
              title={cotizacion ? 'Este carrito ya viene de una cotización' : 'Guardar el carrito como cotización'}
              className="flex-1 flex items-center justify-center gap-2 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Printer className="w-4 h-4" />
              Cotización
            </button>
          </div>
        </div>
      </div>

      {modal === 'efectivo' && (
        <EfectivoModal
          total={total}
          procesando={processing}
          onClose={() => setModal(null)}
          onConfirmar={(montoRecibido) => processSale('efectivo', { montoRecibido })}
        />
      )}

      {modal === 'mixto' && (
        <MixtoModal
          total={total}
          procesando={processing}
          onClose={() => setModal(null)}
          onConfirmar={(montoTarjeta, montoRecibido) => processSale('mixto', { montoTarjeta, montoRecibido })}
        />
      )}

      {modal === 'transferencia' && (
        <TransferenciaModal
          total={total}
          procesando={processing}
          onClose={() => setModal(null)}
          onConfirmar={() => processSale('transferencia')}
        />
      )}

      {modal === 'descuento' && (
        <DescuentoModal
          subtotal={subtotal}
          descontar={descontar}
          actual={descuento}
          onClose={() => setModal(null)}
          onAplicar={(nuevo) => {
            setDescuento(nuevo);
            setModal(null);
          }}
        />
      )}

      {modal === 'cotizacion' && (
        <CotizacionModal
          carrito={{
            items: cart.map((item) => ({ productoId: item.id, cantidad: item.quantity })),
            tipoPrecio,
            totalEsperado: total,
            descuentoTipo: descuento.tipo,
            descuentoValor: descuento.valor,
          }}
          onClose={() => setModal(null)}
          onGuardada={() => setCart(() => [])}
        />
      )}

      {modal === 'fiado' && (
        <FiadoModal
          total={total}
          procesando={processing}
          onClose={() => setModal(null)}
          onConfirmar={(cliente) => processSale('fiado', { cliente })}
        />
      )}
    </div>
  );
}
