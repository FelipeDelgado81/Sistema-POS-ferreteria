import { expect, it } from 'vitest';
import { carritoDeCotizacion, precioEnVenta } from '@/pages/ventas/carritoCotizado';
import { mockProductos } from '@/mock/productos';
import { cotizacion } from '../cotizaciones/cotizacionPrueba';

const martillo = { ...mockProductos[0], id: 'p1', name: 'Martillo', priceRetail: 1200, priceWholesale: 900, active: true };
const cable = { ...mockProductos[0], id: 'p2', name: 'Cable', priceRetail: 500, priceWholesale: 400, active: true };
const vencida = { ...cotizacion, estado: 'vencida' as const };

it('carga productos, cantidades, tipo de precio y descuento', () => {
  const carrito = carritoDeCotizacion({ ...cotizacion, tipoPrecio: 'mayorista' }, [cable, martillo]);
  expect(carrito.items.map((i) => [i.id, i.quantity])).toEqual([['p1', 2], ['p2', 2.5]]);
  expect(carrito.priceType).toBe('wholesale');
  expect(carrito.descuento).toEqual({ tipo: 'fixed', valor: 250 });
  expect(carrito.cotizacion).toMatchObject({ id: 'q1', numero: 12, faltan: [] });
});

it('mientras vale, respeta el precio cotizado solo en lo cotizado y con su tipo de precio', () => {
  const { cotizacion: c } = carritoDeCotizacion(cotizacion, [martillo, cable]);
  expect(precioEnVenta(martillo, 'retail', c)).toBe(1000);
  expect(precioEnVenta(martillo, 'wholesale', c)).toBe(900);
  expect(precioEnVenta({ ...martillo, id: 'otro' }, 'retail', c)).toBe(1200);
  expect(precioEnVenta(martillo, 'retail', null)).toBe(1200);
});

it('vencida, usa los precios de hoy y no trae el descuento', () => {
  const carrito = carritoDeCotizacion(vencida, [martillo, cable]);
  expect(precioEnVenta(martillo, 'retail', carrito.cotizacion)).toBe(1200);
  expect(carrito.descuento).toEqual({ tipo: 'none', valor: 0 });
});

it('deja fuera lo que ya no se vende y dice qué fue', () => {
  const carrito = carritoDeCotizacion(cotizacion, [{ ...martillo, active: false }, cable]);
  expect(carrito.items.map((i) => i.id)).toEqual(['p2']);
  expect(carrito.cotizacion.faltan).toEqual(['Martillo']);
});
