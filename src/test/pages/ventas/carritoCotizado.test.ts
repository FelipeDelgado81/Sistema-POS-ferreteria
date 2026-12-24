import { expect, it } from 'vitest';
import { carritoDeCotizacion, lineasEnVenta } from '@/pages/ventas/carritoCotizado';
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

it('mientras vale, respeta el precio cotizado solo en la cantidad cotizada y con su tipo de precio', () => {
  const { cotizacion: c } = carritoDeCotizacion(cotizacion, [martillo, cable]);
  const cotizada = (cantidad: number) => ({ cantidad, precio: 1000, cotizada: true });
  const deHoy = (cantidad: number, precio: number) => ({ cantidad, precio, cotizada: false });
  expect(lineasEnVenta(martillo, 1, 'retail', c)).toEqual([cotizada(1)]);
  expect(lineasEnVenta(martillo, 2, 'retail', c)).toEqual([cotizada(2)]);
  expect(lineasEnVenta(martillo, 5, 'retail', c)).toEqual([cotizada(2), deHoy(3, 1200)]);
  expect(lineasEnVenta(martillo, 2, 'wholesale', c)).toEqual([deHoy(2, 900)]);
  expect(lineasEnVenta({ ...martillo, id: 'otro' }, 2, 'retail', c)).toEqual([deHoy(2, 1200)]);
  expect(lineasEnVenta(martillo, 2, 'retail', null)).toEqual([deHoy(2, 1200)]);
  // 2,7 − 2,5 no da 0,2 justo en JavaScript.
  expect(lineasEnVenta(cable, 2.7, 'retail', c).map((l) => l.cantidad)).toEqual([2.5, 0.2]);
});

it('vencida, usa los precios de hoy y no trae el descuento', () => {
  const carrito = carritoDeCotizacion(vencida, [martillo, cable]);
  expect(lineasEnVenta(martillo, 2, 'retail', carrito.cotizacion)).toEqual([{ cantidad: 2, precio: 1200, cotizada: false }]);
  expect(carrito.descuento).toEqual({ tipo: 'none', valor: 0 });
});

it('deja fuera lo que ya no se vende y dice qué fue', () => {
  const carrito = carritoDeCotizacion(cotizacion, [{ ...martillo, active: false }, cable]);
  expect(carrito.items.map((i) => i.id)).toEqual(['p2']);
  expect(carrito.cotizacion.faltan).toEqual(['Martillo']);
});
