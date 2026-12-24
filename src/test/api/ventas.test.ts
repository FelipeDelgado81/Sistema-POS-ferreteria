// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, usarRol } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const NO_EXISTE = '00000000-0000-0000-0000-000000000000';
const llamar = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, body?: object) => {
  const req = request(app)[metodo](`/api${ruta}`).set('Cookie', COOKIE);
  return body ? req.send(body) : req;
};

let productoId: string;
let clienteId: string;
const venta = (cambios = {}) => ({
  items: [{ productoId, cantidad: 2 }],
  medioPago: 'efectivo',
  tipoPrecio: 'mayorista',
  totalEsperado: 1800,
  montoRecibido: 2000,
  ...cambios,
});
const vender = (cambios = {}) => llamar('post', '/ventas', venta(cambios));
const stock = async () => (await base.filas<{ stock: number }>('select stock::float from productos'))[0].stock;

beforeEach(async () => {
  await reiniciar();
  await usarRol('seller');
  await base.db.exec('truncate productos, clientes, ventas, caja_diaria cascade; insert into caja_diaria default values');
  productoId = await base.insertar(
    `insert into productos (codigo_barra, nombre, stock, precio_venta_minorista, precio_venta_mayorista)
     values ('1', 'Martillo', 10, 1000, 900) returning id`,
  );
  clienteId = await base.insertar(
    "insert into clientes (razon_social, rut) values ('Eva', '1-9') returning id",
  );
});

afterAll(() => base.db.close());

describe('POST /api/ventas', () => {
  it('vende al precio de la base, descuenta stock y guarda al vendedor', async () => {
    const res = await vender({ items: [{ productoId, cantidad: 2, precioUnitario: 1 }] });
    expect(res.status).toBe(201);
    expect(await stock()).toBe(8);

    const detalle = await llamar('get', `/ventas/${res.body.id}`);
    expect(detalle.body).toEqual({
      id: res.body.id,
      fecha: expect.any(String),
      clienteNombre: null,
      clienteRut: null,
      subtotal: 1800,
      descuentoTipo: 'none',
      descuentoValor: 0,
      descuentoMonto: 0,
      total: 1800,
      medioPago: 'efectivo',
      estado: 'completada',
      montoRecibido: 2000,
      vuelto: 200,
      redondeo: 0,
      pagoEfectivo: 1800,
      pagoTarjeta: 0,
      numeroDte: null,
      vendedorNombre: 'Ana',
      items: [
        {
          id: expect.any(String), productoId, productoNombre: 'Martillo', codigo: '1', unidad: 'unidad',
          cantidad: 2, cantidadDevuelta: 0, precioUnitario: 900, total: 1800,
        },
      ],
      devuelto: 0,
      devoluciones: [],
      mediosDevolucion: ['efectivo'],
    });
    expect(await base.filas('select usuario_id from ventas')).toEqual([
      { usuario_id: '11111111-1111-1111-1111-111111111111' },
    ]);
  });

  it('una venta fiada queda como deuda del cliente', async () => {
    expect((await vender({ medioPago: 'fiado', clienteId, montoRecibido: undefined })).status).toBe(201);
    const { body } = await llamar('get', '/ventas');
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ clienteNombre: 'Eva', medioPago: 'fiado', total: 1800 });
    expect((await llamar('get', `/clientes/${clienteId}`)).body.deuda).toBe(1800);
  });

  it('vende por metro con decimales', async () => {
    await base.db.exec("update productos set unidad = 'metro'");
    const res = await vender({ items: [{ productoId, cantidad: 2.35 }], totalEsperado: 2115, montoRecibido: 2200 });
    expect(res.status).toBe(201);
    expect(await stock()).toBe(7.65);
    const { body } = await llamar('get', `/ventas/${res.body.id}`);
    expect(body.items).toMatchObject([{ cantidad: 2.35, total: 2115 }]);
  });

  it('acepta el pago con transferencia', async () => {
    const res = await vender({ medioPago: 'transferencia', montoRecibido: undefined });
    expect(res.status).toBe(201);
    const { body } = await llamar('get', '/ventas?medioPago=transferencia');
    expect(body).toMatchObject([{ medioPago: 'transferencia', total: 1800 }]);
  });

  it('cobra una parte con tarjeta y otra en efectivo, y redondea solo el efectivo', async () => {
    await base.db.exec('update productos set precio_venta_mayorista = 831');
    const res = await vender({ medioPago: 'mixto', montoTarjeta: 1000, montoRecibido: 700, totalEsperado: 1662 });
    expect(res.status).toBe(201);
    expect((await llamar('get', `/ventas/${res.body.id}`)).body).toMatchObject({
      medioPago: 'mixto', total: 1662, pagoTarjeta: 1000, pagoEfectivo: 660, redondeo: -2, vuelto: 40,
    });
  });

  it.each([
    ['tipo de precio desconocido', { tipoPrecio: 'regalo' }, 'El tipo de precio debe ser minorista o mayorista'],
    ['fiado sin cliente', { medioPago: 'fiado' }, 'Una venta fiada necesita un cliente'],
    ['sin productos', { items: [] }, 'La venta debe tener al menos un producto'],
    ['cantidad con 4 decimales', { items: [{ productoId: 'p', cantidad: 1.2345 }] }, 'La cantidad debe ser mayor a cero y menor a un millón, con hasta 3 decimales'],
    ['cantidad que no es número', { items: [{ productoId: 'p', cantidad: '2' }] }, 'La cantidad debe ser mayor a cero y menor a un millón, con hasta 3 decimales'],
    ['cantidad enorme', { items: [{ productoId: 'p', cantidad: 1_000_000 }] }, 'La cantidad debe ser mayor a cero y menor a un millón, con hasta 3 decimales'],
    ['un producto repetido', { items: [1, 2].map(() => ({ productoId: 'p', cantidad: 1 })) }, 'Hay un producto repetido en la venta'],
    ['total distinto', { totalEsperado: 1 }, 'Los precios cambiaron. Revisa el total antes de cobrar'],
    ['total que no es número', { totalEsperado: 'x' }, 'Los montos de la venta deben ser números válidos'],
    ['monto con tarjeta que no es número', { medioPago: 'mixto', montoTarjeta: 'x' }, 'Los montos de la venta deben ser números válidos'],
    ['efectivo que no alcanza', { montoRecibido: 1000 }, 'El efectivo recibido no alcanza'],
    ['monto recibido que no es número', { montoRecibido: 'x' }, 'Los montos de la venta deben ser números válidos'],
  ])('rechaza: %s', async (_caso, cambios, mensaje) => {
    const res = await vender(cambios);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
    expect(await stock()).toBe(10);
  });

  it('rechaza un descuento que no es número, aunque sea administrador', async () => {
    await usarRol('admin');
    const res = await vender({ descuentoTipo: 'percent', descuentoValor: 'x', totalEsperado: undefined });
    expect(res.status).toBe(400);
    expect(await base.contar('ventas')).toBe(0);
  });

  it('rechaza una venta por un total que solo puede ser un error', async () => {
    const res = await vender({
      items: [{ productoId, cantidad: 200_000, sinStock: true }], medioPago: 'tarjeta', totalEsperado: undefined, montoRecibido: undefined,
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('El total no puede pasar de $99.999.999. Revisa las cantidades');
    expect(await base.contar('ventas')).toBe(0);
  });

  it('sin stock suficiente no guarda nada', async () => {
    const res = await vender({ items: [{ productoId, cantidad: 11 }], totalEsperado: 9900, montoRecibido: 9900 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Stock insuficiente para Martillo');
    expect(await base.contar('ventas')).toBe(0);
  });

  it('un vendedor puede vender sin stock si lo confirma', async () => {
    const res = await vender({ items: [{ productoId, cantidad: 11, sinStock: true }], totalEsperado: 9900, montoRecibido: 9900 });
    expect(res.status).toBe(201);
    expect(await stock()).toBe(-1);
    const [producto] = (await llamar('get', '/productos')).body;
    expect(producto.porContar).toEqual({ cantidad: 1, desde: expect.any(String) });
  });

  it('con la caja cerrada no se puede vender', async () => {
    await base.db.exec("update caja_diaria set estado = 'cerrada'");
    const res = await vender();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No hay una caja abierta hoy. Abre la caja antes de vender');
  });

  it('un vendedor no puede aplicar descuentos, un administrador sí', async () => {
    const conDescuento = { descuentoTipo: 'percent', descuentoValor: 10, totalEsperado: 1620 };
    expect((await vender(conDescuento)).status).toBe(403);
    expect(await stock()).toBe(10);

    await usarRol('admin');
    expect((await vender(conDescuento)).status).toBe(201);
  });
});

describe('GET /api/ventas', () => {
  const totales = async (filtro: string) =>
    (await llamar('get', `/ventas?${filtro}`)).body.map((v: { total: number }) => v.total);

  it('filtra por días completos en hora de Chile, de la más nueva a la más antigua', async () => {
    await base.db.exec(`insert into ventas (fecha, total, medio_pago) values
      ('2026-12-22T02:59:59Z', 1, 'efectivo'),
      ('2026-12-22T03:00:00Z', 2, 'efectivo'),
      ('2026-12-24T02:59:59Z', 3, 'efectivo'),
      ('2026-12-24T03:00:00Z', 4, 'efectivo')`);
    expect(await totales('desde=2026-12-22&hasta=2026-12-23')).toEqual([3, 2]);
  });

  it('filtra por medio de pago y estado', async () => {
    await base.db.exec(`insert into ventas (total, medio_pago, estado) values
      (1, 'efectivo', 'completada'), (2, 'tarjeta', 'completada'), (3, 'tarjeta', 'anulada')`);
    expect(await totales('medioPago=tarjeta&estado=completada')).toEqual([2]);
    expect(await totales('medioPago=&estado=')).toHaveLength(3);
  });

  it('rechaza una fecha inválida', async () => {
    expect((await llamar('get', '/ventas?hasta=ayer')).status).toBe(400);
  });

  it('una venta que no existe da 404', async () => {
    const res = await llamar('get', `/ventas/${NO_EXISTE}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Venta no encontrada');
  });
});

it('anular devuelve el stock y guarda el motivo y quién fue', async () => {
  const { id } = (await vender()).body;
  await usarRol('admin');
  const res = await llamar('post', `/ventas/${id}/anular`, { motivo: ' Error ' });
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ id, estado: 'anulada', items: [{ cantidad: 2 }] });
  expect(await stock()).toBe(10);
  expect(await base.filas('select motivo, usuario_nombre from devoluciones')).toEqual([
    { motivo: 'Error', usuario_nombre: 'Ana' },
  ]);
  expect((await llamar('post', `/ventas/${id}/anular`)).status).toBe(400);
});

describe('devolver un producto', () => {
  const detalle = async (id: string) => (await llamar('get', `/ventas/${id}`)).body;
  const pedido = async (id: string, cambios = {}) => ({
    items: [{ detalleId: (await detalle(id)).items[0].id, cantidad: 1 }], medio: 'efectivo', ...cambios,
  });

  it('primero dice cuánto hay que devolver, sin cambiar nada, y después lo guarda', async () => {
    const { id } = (await vender()).body;
    await usarRol('admin');
    const calculo = await llamar('post', `/ventas/${id}/devolver/calcular`, await pedido(id));
    expect(calculo.status).toBe(200);
    expect(calculo.body).toEqual({ monto: 900, efectivo: 900, otro: 0, deuda: 0 });
    expect(await stock()).toBe(8);

    const res = await llamar('post', `/ventas/${id}/devolver`, await pedido(id, { motivo: ' Fallado ' }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      estado: 'completada', total: 1800, devuelto: 900,
      items: [{ cantidad: 2, cantidadDevuelta: 1 }],
      devoluciones: [{
        motivo: 'Fallado', usuario: 'Ana', monto: 900, efectivo: 900, otro: 0, medioOtro: null, deuda: 0,
        items: [{ productoNombre: 'Martillo', unidad: 'unidad', cantidad: 1 }],
      }],
    });
    expect(await stock()).toBe(9);
    expect((await llamar('get', '/ventas')).body[0].devuelto).toBe(900);
    expect((await llamar('get', '/caja/actual')).body).toMatchObject({ ventasEfectivo: 1800, retiros: 900, efectivoEsperado: 900 });
  });

  it('no la guarda si los montos ya no son los que se mostraron', async () => {
    const { id } = (await vender()).body;
    await usarRol('admin');
    const visto = (await llamar('post', `/ventas/${id}/devolver/calcular`, await pedido(id))).body;
    const res = await llamar('post', `/ventas/${id}/devolver`, await pedido(id, { esperado: { ...visto, efectivo: 500 } }));
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Los montos cambiaron mientras tanto. Revísalos antes de confirmar');
    expect(await stock()).toBe(8);
    expect((await llamar('post', `/ventas/${id}/devolver`, await pedido(id, { esperado: visto }))).status).toBe(200);
  });

  it('ofrece devolver a la tarjeta solo si se pagó con tarjeta', async () => {
    const { id } = (await vender({ medioPago: 'mixto', montoTarjeta: 500, montoRecibido: undefined })).body;
    expect((await detalle(id)).mediosDevolucion).toEqual(['efectivo', 'tarjeta']);
    const otra = (await vender({ medioPago: 'transferencia', montoRecibido: undefined })).body;
    expect((await detalle(otra.id)).mediosDevolucion).toEqual(['efectivo', 'transferencia']);
  });

  it('en un fiado, el cliente ve lo que se descontó de su deuda', async () => {
    const { id } = (await vender({ medioPago: 'fiado', clienteId, montoRecibido: undefined })).body;
    await usarRol('admin');
    await llamar('post', `/ventas/${id}/devolver`, await pedido(id));
    expect((await llamar('get', `/fiados?clienteId=${clienteId}`)).body).toMatchObject([
      { montoOriginal: 1800, devuelto: 900, saldoPendiente: 900 },
    ]);
  });

  it.each([
    [{ items: [] }, 'Elige al menos un producto para devolver'],
    [{ items: [{ detalleId: NO_EXISTE, cantidad: 'x' }] }, 'La cantidad debe ser mayor a cero y menor a un millón, con hasta 3 decimales'],
    [{ medio: 'fiado' }, 'Se devuelve en efectivo, a la tarjeta o por transferencia'],
  ])('rechaza %j', async (cambios, mensaje) => {
    const { id } = (await vender()).body;
    await usarRol('admin');
    const res = await llamar('post', `/ventas/${id}/devolver`, await pedido(id, cambios));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
  });
});

it('al anular una venta de otro día se elige si se devolvió el efectivo', async () => {
  const ids = [(await vender()).body.id, (await vender()).body.id];
  await base.db.exec(`
    update ventas set fecha = fecha - interval '1 day';
    update caja_diaria set fecha = fecha - 1, estado = 'cerrada';
    insert into caja_diaria default values;
  `);
  await usarRol('admin');
  expect((await llamar('post', `/ventas/${ids[0]}/anular`, { devolverEfectivo: false })).status).toBe(200);
  expect(await base.contar('movimientos_caja')).toBe(0);
  expect((await llamar('post', `/ventas/${ids[1]}/anular`, { devolverEfectivo: true })).status).toBe(200);
  expect(await base.contar('movimientos_caja')).toBe(1);
});
