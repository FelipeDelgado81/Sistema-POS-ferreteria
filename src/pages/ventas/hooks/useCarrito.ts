import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CartItem, Descuento } from '@/types';
import type { CotizacionEnCarrito, PriceType } from '../carritoCotizado';

export interface Carrito {
  items: CartItem[];
  priceType: PriceType;
  descuento: Descuento;
  // De dónde viene el carrito, si se pasó una cotización a venta.
  cotizacion: CotizacionEnCarrito | null;
}

const SIN_DESCUENTO: Descuento = { tipo: 'none', valor: 0 };

const CARRITO_KEY = ['carrito'];
const VACIO: Carrito = { items: [], priceType: 'retail', descuento: SIN_DESCUENTO, cotizacion: null };

// Vive junto a los demás datos de la app: se conserva al cambiar de pantalla y se
// borra al cerrar la sesión.
export function useCarrito() {
  const qc = useQueryClient();
  const { data: carrito = VACIO } = useQuery<Carrito>({
    queryKey: CARRITO_KEY,
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const cambiar = (cambio: (prev: Carrito) => Partial<Carrito>) =>
    qc.setQueryData<Carrito>(CARRITO_KEY, (prev = VACIO) => ({ ...prev, ...cambio(prev) }));

  return {
    ...carrito,
    setItems: (cambio: (prev: CartItem[]) => CartItem[]) =>
      cambiar((prev) => {
        const items = cambio(prev.items);
        // El descuento y la cotización eran de este cliente: no pasan a la venta que sigue.
        return items.length > 0 ? { items } : { items, descuento: SIN_DESCUENTO, cotizacion: null };
      }),
    setPriceType: (priceType: PriceType) => cambiar(() => ({ priceType })),
    setDescuento: (descuento: Descuento) => cambiar(() => ({ descuento })),
    soltarCotizacion: () => cambiar(() => ({ cotizacion: null, descuento: SIN_DESCUENTO })),
    reemplazar: (nuevo: Carrito) => cambiar(() => nuevo),
  };
}
