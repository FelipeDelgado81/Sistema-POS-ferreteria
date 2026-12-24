import { useState, useRef, useEffect } from 'react';
import { Search, ShoppingCart, Trash2, Printer, CreditCard, Banknote, Clock, Landmark, Percent, Usb, CheckCircle2, AlertCircle } from 'lucide-react';
import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { MEDIO_LABEL } from '@/lib/mediosPago';
import Modal from '@/components/shared/Modal';
import { PRODUCTOS_KEY, useProductosQuery } from '@/hooks/queries/useProductosQuery';
import { useAuth } from '@/hooks/useAuth';
import { CAJA_KEY } from '@/hooks/queries/useCajaQuery';
import { CLIENTES_KEY } from '@/hooks/queries/useClientesQuery';
import { FIADOS_KEY } from '@/hooks/queries/useFiadosQuery';
import { VENTAS_KEY } from '@/hooks/queries/useVentasQuery';
import { UNIDADES, cantidadValida, formatearCantidad, redondearCantidad } from '@/lib/cantidades';
import { montoDescuento, totalLinea } from '@/lib/montos';
import { buscarPorCodigo, filtrarProductos } from './buscarProductos';
import CantidadInput from './components/CantidadInput';
import DescuentoModal from './components/DescuentoModal';
import FiadoModal from './components/FiadoModal';
import TransferenciaModal from './components/TransferenciaModal';
import { createVenta } from '@/services/ventasService';
import type { Cliente, Producto, CartItem, MedioPago, Descuento } from '@/types';

// Dibujar miles de botones haría lenta la pantalla en cada tecla.
const MAX_VISIBLES = 60;

const SIN_DESCUENTO: Descuento = { tipo: 'none', valor: 0 };

export default function POS() {
  const qc = useQueryClient();
  const { esAdmin } = useAuth();
  const { data: allProductos = [], isLoading: loadingProductos, isError } = useProductosQuery();
  const productos = allProductos.filter((p) => p.active && p.stock > 0);

  const [cartItems, setCart] = useState<CartItem[]>([]);
  // Los precios del carrito siguen a los productos cuando estos se actualizan.
  const cart = cartItems.map((item) => ({
    ...(allProductos.find((p) => p.id === item.id) ?? item),
    quantity: item.quantity,
  }));
  const [searchTerm, setSearchTerm] = useState('');
  const encontrados = filtrarProductos(productos, searchTerm);
  const [priceType, setPriceType] = useState<'retail' | 'wholesale'>('retail');
  const [descuento, setDescuento] = useState<Descuento>(SIN_DESCUENTO);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [modal, setModal] = useState<'efectivo' | 'transferencia' | 'fiado' | 'descuento' | null>(null);
  const [cashReceived, setCashReceived] = useState('');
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
    const product = buscarPorCodigo(allProductos.filter((p) => p.active), searchTerm);

    if (product && product.stock > 0) {
      elegirProducto(product);
    } else if (product || encontrados.length === 0) {
      setErrorMessage(product ? `"${product.name}" no tiene stock` : 'Producto no encontrado');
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
    const cantidad = enCarrito ? redondearCantidad(enCarrito.quantity + 1) : Math.min(1, product.stock);
    if (cantidad > product.stock) {
      setErrorMessage(`Stock insuficiente para "${product.name}"`);
      setTimeout(() => setErrorMessage(''), 2500);
      return;
    }
    if (enCarrito) updateQuantity(product.id, cantidad);
    else setCart((prev) => [...prev, { ...product, quantity: cantidad }]);
  };

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
    // El descuento era para este cliente: no pasa a la venta que sigue.
    if (cartItems.length === 1) setDescuento(SIN_DESCUENTO);
  };

  const updateQuantity = (id: string, quantity: number) =>
    setCart((prev) => prev.map((item) => (item.id === id ? { ...item, quantity } : item)));

  const precioDe = (p: Producto) => (priceType === 'retail' ? p.priceRetail : p.priceWholesale);

  const subtotal = cart.reduce((sum, item) => sum + totalLinea(item.quantity, precioDe(item)), 0);
  const sePuedeCobrar = cart.length > 0 && !processing && cart.every((item) => cantidadValida(item.quantity, item) && precioDe(item) > 0);

  const discountAmount = montoDescuento(subtotal, descuento.tipo, descuento.valor);
  const total = subtotal - discountAmount;
  const receivedAmount = Number(cashReceived) || 0;
  const change = Math.max(0, receivedAmount - total);
  const isValidCash = receivedAmount >= total;

  const abrirEfectivo = () => {
    setCashReceived('');
    setModal('efectivo');
  };

  const processSale = async (medioPago: MedioPago, montoRecibido: number | null, cliente?: Cliente) => {
    setProcessing(true);
    try {
      const items = cart.map((item) => ({
        productoId: item.id,
        cantidad: item.quantity,
      }));

      await createVenta({
        items,
        medioPago,
        tipoPrecio: priceType === 'retail' ? 'minorista' : 'mayorista',
        totalEsperado: total,
        descuentoTipo: descuento.tipo,
        descuentoValor: descuento.valor,
        montoRecibido: montoRecibido != null ? montoRecibido : undefined,
        clienteId: cliente?.id,
      });

      setCart([]);
      setDescuento(SIN_DESCUENTO);
      setModal(null);
      setSuccessMessage(
        `Venta por $${total.toLocaleString('es-CL')} completada (${MEDIO_LABEL[medioPago]}${cliente ? ` a ${cliente.razonSocial}` : ''}).`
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
      for (const queryKey of [PRODUCTOS_KEY, VENTAS_KEY, CAJA_KEY, CLIENTES_KEY, FIADOS_KEY]) {
        qc.invalidateQueries({ queryKey });
      }
      setProcessing(false);
    }
  };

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
                No hay productos con stock disponible
              </div>
            ) : encontrados.length === 0 ? (
              <div className="col-span-full flex items-center justify-center py-16 text-slate-400">
                Ningún producto con stock coincide con la búsqueda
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
                  <span className="text-xs text-slate-400 mt-1">Stock: {formatearCantidad(product.stock, product.unidad)}</span>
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

        <div className="flex-1 overflow-y-auto p-4">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-4">
              <ShoppingCart className="w-16 h-16 opacity-20" />
              <p>El carrito está vacío</p>
            </div>
          ) : (
            <div className="space-y-3">
              {cart.map((item) => {
                const itemPrice = precioDe(item);
                return (
                  <div key={item.id} className="flex gap-3 p-3 border border-slate-100 rounded-lg bg-slate-50/50">
                    <div className="flex-1 min-w-0">
                      <h4 className="font-medium text-slate-800 text-sm truncate">{item.name}</h4>
                      <div className="text-orange-600 font-semibold text-sm mt-1">
                        ${itemPrice.toLocaleString('es-CL')}
                        {item.unidad !== 'unidad' && ` por ${UNIDADES[item.unidad].nombre.toLowerCase()}`}
                      </div>
                      {item.quantity !== 1 && (
                        <div className="text-slate-500 text-xs mt-0.5">
                          Total: ${totalLinea(item.quantity, itemPrice).toLocaleString('es-CL')}
                        </div>
                      )}
                      {itemPrice <= 0 && (
                        <p className="text-rose-600 text-xs mt-0.5">
                          No tiene precio {priceType === 'retail' ? 'de venta' : 'mayorista'}
                        </p>
                      )}
                      {!cantidadValida(item.quantity, item) && (
                        <p className="text-rose-600 text-xs mt-0.5">
                          {item.quantity > item.stock
                            ? `Quedan ${formatearCantidad(item.stock, item.unidad)}`
                            : item.unidad === 'unidad'
                              ? 'Escribe una cantidad entera'
                              : 'Escribe una cantidad, con hasta 3 decimales'}
                        </p>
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
                <span>Descuento{descuento.tipo === 'percent' && ` ${descuento.valor.toLocaleString('es-CL')}%`}</span>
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
              onClick={() => abrirEfectivo()}
              disabled={!sePuedeCobrar}
              className="flex flex-col items-center justify-center gap-2 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Banknote className="w-6 h-6" />
              Efectivo (F8)
            </button>
            <button
              onClick={() => processSale('tarjeta', null)}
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
            <button className="flex-1 flex items-center justify-center gap-2 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium transition-colors">
              <Printer className="w-4 h-4" />
              Cotización
            </button>
            <button
              className="flex items-center justify-center p-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-400 hover:text-slate-600 rounded-lg transition-colors"
              title="Conectar Cajón/Impresora USB"
            >
              <Usb className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      <Modal isOpen={modal === 'efectivo'} onClose={() => setModal(null)} title="Pago en Efectivo">
        <div className="space-y-6">
          <div className="text-center">
            <p className="text-sm font-medium text-slate-500 mb-1">Total a Pagar</p>
            <p className="text-4xl font-bold text-slate-900">${total.toLocaleString('es-CL')}</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">Monto Recibido</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold text-xl">$</span>
              <input
                autoFocus
                type="number"
                value={cashReceived}
                onChange={(e) => setCashReceived(e.target.value)}
                className="w-full pl-8 pr-4 py-3 text-2xl font-bold border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/20 transition-all"
                placeholder="0"
              />
            </div>
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="flex justify-between items-center">
              <span className="text-sm font-medium text-slate-600">Vuelto</span>
              <span className={cn('text-2xl font-bold', receivedAmount >= total ? 'text-emerald-600' : 'text-rose-500')}>
                ${change.toLocaleString('es-CL')}
              </span>
            </div>
            {receivedAmount > 0 && receivedAmount < total && (
              <p className="text-xs font-medium text-rose-500 mt-2 text-right">
                Faltan ${(total - receivedAmount).toLocaleString('es-CL')}
              </p>
            )}
          </div>

          <div className="flex gap-3 pt-2">
            <button
              onClick={() => setModal(null)}
              className="flex-1 py-3 px-4 bg-white border border-slate-300 text-slate-700 font-medium rounded-xl hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={() => processSale('efectivo', receivedAmount)}
              disabled={!isValidCash || processing}
              className="flex-1 py-3 px-4 bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-300 disabled:text-slate-500 text-white font-medium rounded-xl transition-colors flex justify-center items-center gap-2"
            >
              <CheckCircle2 className="w-5 h-5" />
              {processing ? 'Procesando...' : 'Confirmar Venta'}
            </button>
          </div>
        </div>
      </Modal>

      {modal === 'transferencia' && (
        <TransferenciaModal
          total={total}
          procesando={processing}
          onClose={() => setModal(null)}
          onConfirmar={() => processSale('transferencia', null)}
        />
      )}

      {modal === 'descuento' && (
        <DescuentoModal
          subtotal={subtotal}
          actual={descuento}
          onClose={() => setModal(null)}
          onAplicar={(nuevo) => {
            setDescuento(nuevo);
            setModal(null);
          }}
        />
      )}

      {modal === 'fiado' && (
        <FiadoModal
          total={total}
          procesando={processing}
          onClose={() => setModal(null)}
          onConfirmar={(cliente) => processSale('fiado', null, cliente)}
        />
      )}
    </div>
  );
}
