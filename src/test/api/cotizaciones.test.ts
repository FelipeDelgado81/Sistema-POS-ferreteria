// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, usarRol } from './sesionPrueba';
import { createApp } from '../../../server/app';
import { fechaChile, sumarDias } from '../../../server/lib/fechas';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post', ruta: string, body?: object) => {
  const req = request(app)[metodo](`/api${ruta}`).set('Cookie', COOKIE);
  return body ? req.send(body) : req;
};

const HOY = fechaChile();
let martillo: string;
let cable: string;
let clienteId: string;

const cotizar = (cambios = {}) =>
  llamar('post', '/cotizaciones', {
    items: [{ productoId: martillo, cantidad: 2 }, { productoId: cable, cantidad: 2.5 }],
    tipoPrecio: 'minorista',
    totalEsperado: 3250,
    vence: sumarDias(HOY, 15),
    ...cambios,
  });
const vender = (cotizacionId: string, cambios = {}) =>
  llamar('post', '/ventas', {
    items: [{ productoId: martillo, cantidad: 2 }, { productoId: cable, cantidad: 2.5 }],
    medioPago: 'tarjeta',
    tipoPrecio: 'minorista',
    cotizacionId,
    ...cambios,
  });
const ver = async (id: string) => (await llamar('get', `/cotizaciones/${id}`)).body;
const vencer = () => base.db.exec("update cotizaciones set vence = current_date - 5");
const subirPrecio = () => base.filas('update productos set precio_venta_minorista = 1200 where id = $1', [martillo]);
const total = async (ventaId: string) => (await llamar('get', `/ventas/${ventaId}`)).body.total;

beforeEach(async () => {
  await reiniciar();
  await usarRol('seller');
  await base.db.exec('truncate cotizaciones, productos, clientes, ventas, caja_diaria cascade; insert into caja_diaria default values');
  const producto = (codigo: string, nombre: string, precio: number, unidad: string) =>
    base.insertar(
      `insert into productos (codigo_barra, nombre, stock, precio_venta_minorista, precio_venta_mayorista, unidad)
       values ($1, $2, 10, $3, 400, $4) returning id`,
      [codigo, nombre, precio, unidad],
    );
  martillo = await producto('1', 'Martillo', 1000, 'unidad');
  cable = await producto('2', 'Cable', 500, 'metro');
  clienteId = await base.insertar("insert into clientes (razon_social, rut) values ('Éva Peña', '1-9') returning id");
});

afterAll(() => base.db.close());

describe('guardar una cotización', () => {
  it('guarda los precios de la base y no mueve stock ni ventas', async () => {
    const res = await cotizar({ clienteId });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      numero: expect.any(Number), clienteId, clienteNombre: 'Éva Peña', clienteRut: '1-9', vendedorNombre: 'Ana',
      vence: sumarDias(HOY, 15), estado: 'vigente', ventaId: null, tipoPrecio: 'minorista',
      subtotal: 3250, descuentoMonto: 0, total: 3250,
      items: [
        { productoId: martillo, nombre: 'Martillo', unidad: 'unidad', cantidad: 2, precioUnitario: 1000, precioHoy: 1000, total: 2000 },
        { productoId: cable, nombre: 'Cable', unidad: 'metro', cantidad: 2.5, precioUnitario: 500, precioHoy: 500, total: 1250 },
      ],
    });
    expect(await base.contar('ventas')).toBe(0);
    expect(await base.contar('movimientos_caja')).toBe(0);
    expect(await base.filas('select stock::float as s from productos')).toEqual([{ s: 10 }, { s: 10 }]);
  });

  it('se puede cotizar más de lo que queda, sin cliente y con la caja cerrada', async () => {
    await base.db.exec('truncate caja_diaria cascade');
    const res = await cotizar({ items: [{ productoId: martillo, cantidad: 50 }], totalEsperado: 50000 });
    expect(res.status).toBe(201);
    expect(res.body.clienteNombre).toBeNull();
  });

  it('cada una lleva un número mayor que la anterior', async () => {
    const [a, b] = [await cotizar(), await cotizar()];
    expect(b.body.numero).toBeGreaterThan(a.body.numero);
  });

  it.each([
    ['sin productos', { items: [] }, 'La cotización debe tener al menos un producto'],
    ['un producto repetido', () => ({ items: [1, 2].map(() => ({ productoId: martillo, cantidad: 1 })) }), 'Hay un producto repetido en la cotización'],
    ['cantidad inválida', () => ({ items: [{ productoId: martillo, cantidad: 0 }] }), 'La cantidad debe ser mayor a cero y menor a un millón, con hasta 3 decimales'],
    ['media unidad', () => ({ items: [{ productoId: martillo, cantidad: 1.5 }], totalEsperado: undefined }), '"Martillo" se maneja en unidades enteras'],
    ['tipo de precio desconocido', { tipoPrecio: 'regalo' }, 'El tipo de precio debe ser minorista o mayorista'],
    ['una fecha que no existe', { vence: '2026-02-31' }, 'La fecha de vencimiento no es válida'],
    ['una fecha pasada', { vence: sumarDias(HOY, -1) }, 'La fecha de vencimiento ya pasó'],
    ['una validez demasiado larga', { vence: sumarDias(HOY, 91) }, 'Una cotización puede valer hasta 90 días'],
    ['total distinto', { totalEsperado: 1 }, 'Los precios cambiaron. Revisa el total antes de cotizar'],
    ['total que no es número', { totalEsperado: 'x' }, 'Los montos de la cotización deben ser números válidos'],
  ])('rechaza: %s', async (_caso, cambios, mensaje) => {
    const res = await cotizar(typeof cambios === 'function' ? cambios() : cambios);
    expect(res.body.error).toBe(mensaje);
    expect(res.status).toBe(400);
    expect(await base.contar('cotizaciones')).toBe(0);
  });

  it('no cotiza un producto sin precio', async () => {
    await base.db.exec('update productos set precio_venta_minorista = 0');
    expect((await cotizar({ totalEsperado: undefined })).body.error).toBe('"Martillo" no tiene precio minorista');
  });

  it('solo un administrador puede cotizar con descuento', async () => {
    const descuento = { descuentoTipo: 'percent', descuentoValor: 10, totalEsperado: 2925 };
    expect((await cotizar(descuento)).status).toBe(403);
    await usarRol('admin');
    expect((await cotizar(descuento)).body).toMatchObject({ descuentoTipo: 'percent', descuentoValor: 10, descuentoMonto: 325, total: 2925 });
  });
});

describe('buscar cotizaciones', () => {
  it('por número, por cliente sin importar tildes y por estado; la más nueva primero', async () => {
    const primera = (await cotizar({ clienteId })).body;
    await vencer();
    const segunda = (await cotizar()).body;
    const buscar = async (filtro: string) =>
      (await llamar('get', `/cotizaciones?${filtro}`)).body.map((c: { id: string }) => c.id);

    expect(await buscar('')).toEqual([segunda.id, primera.id]);
    expect(await buscar(`buscar=${segunda.numero}`)).toEqual([segunda.id]);
    expect(await buscar('buscar=eva%20pena')).toEqual([primera.id]);
    expect(await buscar('buscar=1-9')).toEqual([primera.id]);
    expect(await buscar('buscar=%25')).toEqual([]);
    expect(await buscar('estado=vencida')).toEqual([primera.id]);
    expect(await buscar('estado=vigente')).toEqual([segunda.id]);
  });

  it('vale hasta el final del último día', async () => {
    expect((await cotizar({ vence: HOY })).body.estado).toBe('vigente');
  });

  it('responde 404 si no existe', async () => {
    const res = await llamar('get', '/cotizaciones/00000000-0000-0000-0000-000000000000');
    expect(res.status).toBe(404);
  });

  it('muestra el precio de hoy, y conserva el nombre de un producto borrado', async () => {
    const { id } = (await cotizar()).body;
    await subirPrecio();
    await base.filas('delete from productos where id = $1', [cable]);
    expect((await ver(id)).items).toMatchObject([
      { nombre: 'Martillo', precioUnitario: 1000, precioHoy: 1200 },
      { productoId: null, nombre: 'Cable', precioUnitario: 500, precioHoy: null },
    ]);
  });
});

describe('vender una cotización', () => {
  it('mientras vale, respeta el precio cotizado y queda como vendida', async () => {
    const { id } = (await cotizar()).body;
    await subirPrecio();
    const res = await vender(id, { totalEsperado: 3250 });
    expect(res.status).toBe(201);
    expect(await total(res.body.id)).toBe(3250);
    expect(await ver(id)).toMatchObject({ estado: 'vendida', ventaId: res.body.id });
    expect(await base.filas('select stock::float as s from productos order by codigo_barra')).toEqual([{ s: 8 }, { s: 7.5 }]);
  });

  it('un producto agregado que no estaba cotizado se cobra al precio de hoy', async () => {
    const { id } = (await cotizar({ items: [{ productoId: cable, cantidad: 1 }], totalEsperado: 500 })).body;
    await base.db.exec('update productos set precio_venta_minorista = precio_venta_minorista * 2');
    const res = await vender(id, { items: [{ productoId: cable, cantidad: 1 }, { productoId: martillo, cantidad: 1 }] });
    expect(await total(res.body.id)).toBe(2500);
  });

  it('lo que pasa de la cantidad cotizada se cobra al precio de hoy, en otra línea', async () => {
    const { id } = (await cotizar()).body;
    await subirPrecio();
    const res = await vender(id, { items: [{ productoId: martillo, cantidad: 5 }, { productoId: cable, cantidad: 1 }], totalEsperado: 6100 });
    expect(res.status).toBe(201);
    const { items } = (await llamar('get', `/ventas/${res.body.id}`)).body;
    const lineas = items.map((i: { cantidad: number; precioUnitario: number; total: number }) => [i.cantidad, i.precioUnitario, i.total]);
    expect(lineas).toEqual(expect.arrayContaining([[2, 1000, 2000], [3, 1200, 3600], [1, 500, 500]]));
    expect(lineas).toHaveLength(3);
    expect(await base.filas('select stock::float as s from productos order by codigo_barra')).toEqual([{ s: 5 }, { s: 9 }]);
  });

  it('con el otro tipo de precio se cobra el de hoy', async () => {
    const { id } = (await cotizar()).body;
    const res = await vender(id, { tipoPrecio: 'mayorista' });
    expect(await total(res.body.id)).toBe(1800);
  });

  it('si venció, cobra los precios de hoy', async () => {
    const { id } = (await cotizar()).body;
    await vencer();
    await subirPrecio();
    expect((await vender(id, { totalEsperado: 3250 })).body.error).toBe('Los precios cambiaron. Revisa el total antes de cobrar');
    const res = await vender(id, { totalEsperado: 3650 });
    expect(res.status).toBe(201);
    expect((await ver(id)).estado).toBe('vendida');
  });

  it('no se vende dos veces, pero si se anula la venta se puede volver a usar', async () => {
    const { id } = (await cotizar()).body;
    const { body: primera } = await vender(id);
    const otra = await vender(id);
    expect(otra.status).toBe(400);
    expect(otra.body.error).toBe('Esta cotización ya se vendió');

    await usarRol('admin');
    await llamar('post', `/ventas/${primera.id}/anular`, {});
    expect(await ver(id)).toMatchObject({ estado: 'vigente', ventaId: null });
    expect((await vender(id)).status).toBe(201);
  });

  it('si la venta falla, la cotización sigue disponible', async () => {
    const { id } = (await cotizar()).body;
    await base.db.exec('update productos set stock = 1');
    expect((await vender(id)).body.error).toBe('Stock insuficiente para Martillo');
    expect((await ver(id)).estado).toBe('vigente');
  });

  it('rechaza una cotización que no existe', async () => {
    expect((await vender('00000000-0000-0000-0000-000000000000')).body.error).toBe('Cotización no encontrada');
  });

  describe('con descuento de un administrador', () => {
    const descuento = { descuentoTipo: 'fixed', descuentoValor: 1000 };
    let id: string;
    beforeEach(async () => {
      await usarRol('admin');
      id = (await cotizar({ ...descuento, totalEsperado: 2250 })).body.id;
      await usarRol('seller');
    });

    it('un vendedor puede cobrar la cotización completa', async () => {
      const res = await vender(id, { ...descuento, totalEsperado: 2250 });
      expect(res.status).toBe(201);
      expect(await total(res.body.id)).toBe(2250);
    });

    it('lo agregado se cobra completo: el descuento es solo por lo cotizado', async () => {
      await usarRol('admin');
      const { id: conPorcentaje } = (await cotizar({ descuentoTipo: 'percent', descuentoValor: 20, totalEsperado: 2600 })).body;
      await usarRol('seller');
      const items = [{ productoId: martillo, cantidad: 6 }, { productoId: cable, cantidad: 2.5 }];
      const res = await vender(conPorcentaje, { descuentoTipo: 'percent', descuentoValor: 20, items, totalEsperado: 6600 });
      expect(res.status).toBe(201);
      expect((await llamar('get', `/ventas/${res.body.id}`)).body).toMatchObject({ subtotal: 7250, descuentoMonto: 650, total: 6600 });
    });

    it('un descuento fijo mayor que lo cotizado no crece al agregar productos', async () => {
      await base.filas('update cotizaciones set descuento_valor = 9000, descuento_monto = subtotal, total = 0 where id = $1', [id]);
      const items = [{ productoId: martillo, cantidad: 6 }, { productoId: cable, cantidad: 2.5 }];
      const res = await vender(id, { descuentoTipo: 'fixed', descuentoValor: 9000, items });
      expect(await total(res.body.id)).toBe(4000);
    });

    it('si un administrador pone otro descuento, es sobre toda la venta', async () => {
      await usarRol('admin');
      const items = [{ productoId: martillo, cantidad: 6 }, { productoId: cable, cantidad: 2.5 }];
      const res = await vender(id, { descuentoTipo: 'percent', descuentoValor: 10, items });
      expect(await total(res.body.id)).toBe(6525);
    });

    it.each([
      ['cambia el descuento', () => ({ ...descuento, descuentoValor: 2000 })],
      ['lleva menos de lo cotizado', () => ({ ...descuento, items: [{ productoId: martillo, cantidad: 2 }] })],
      ['usa el otro tipo de precio', () => ({ ...descuento, tipoPrecio: 'mayorista' })],
    ])('un vendedor no puede si %s', async (_caso, cambios) => {
      expect((await vender(id, cambios())).status).toBe(403);
      expect(await base.contar('ventas')).toBe(0);
    });

    it('un vendedor no puede si la cotización venció', async () => {
      await vencer();
      expect((await vender(id, descuento)).status).toBe(403);
    });
  });
});
