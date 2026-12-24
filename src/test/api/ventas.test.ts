import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { consultas, reiniciar, responderTabla, rpc, usarRol } from './supabaseFalso';
import { createApp } from '../../../server/app';

vi.mock('@supabase/supabase-js', () => import('./supabaseFalso'));

const app = createApp();
const post = (ruta: string, body: object) =>
  request(app).post(ruta).set('Authorization', 'Bearer token').send(body);

const venta = {
  items: [{ productoId: 'p1', cantidad: 2 }],
  medioPago: 'efectivo',
  tipoPrecio: 'mayorista',
  totalEsperado: 1800,
  montoRecibido: 2000,
};

beforeEach(() => {
  reiniciar();
  usarRol('seller');
});

describe('POST /api/ventas', () => {
  it('envía el tipo de precio y el vendedor, e ignora el precio del navegador', async () => {
    const res = await post('/api/ventas', {
      ...venta,
      items: [{ productoId: 'p1', cantidad: 2, precioUnitario: 1 }],
    });
    expect(res.status).toBe(201);
    expect(rpc).toHaveBeenCalledWith('procesar_venta', {
      p_items: [{ producto_id: 'p1', cantidad: 2 }],
      p_medio_pago: 'efectivo',
      p_tipo_precio: 'mayorista',
      p_descuento_tipo: 'none',
      p_descuento_valor: 0,
      p_cliente_id: null,
      p_monto_recibido: 2000,
      p_total_esperado: 1800,
      p_usuario_id: '11111111-1111-1111-1111-111111111111',
      p_usuario_nombre: 'Ana',
    });
  });

  it('rechaza un tipo de precio desconocido', async () => {
    const res = await post('/api/ventas', { ...venta, tipoPrecio: 'regalo' });
    expect(res.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rechaza un fiado sin cliente', async () => {
    const res = await post('/api/ventas', { ...venta, medioPago: 'fiado' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Una venta fiada necesita un cliente');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('un vendedor no puede aplicar descuentos, un administrador sí', async () => {
    const conDescuento = { ...venta, descuentoTipo: 'percent', descuentoValor: 100 };
    expect((await post('/api/ventas', conDescuento)).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();

    usarRol('admin');
    expect((await post('/api/ventas', conDescuento)).status).toBe(201);
  });
});

describe('GET /api/ventas', () => {
  const get = (ruta: string) => request(app).get(ruta).set('Authorization', 'Bearer token');

  it('filtra por días completos en hora de Chile', async () => {
    await get('/api/ventas?desde=2026-12-22&hasta=2026-12-23');
    expect(consultas[0].llamadas).toContainEqual(['gte', 'fecha', '2026-12-22T03:00:00.000Z']);
    expect(consultas[0].llamadas).toContainEqual(['lt', 'fecha', '2026-12-24T03:00:00.000Z']);
  });

  it('rechaza una fecha inválida', async () => {
    expect((await get('/api/ventas?hasta=ayer')).status).toBe(400);
  });
});

describe('POST /api/ventas/:id/anular', () => {
  it('guarda quién anuló', async () => {
    usarRol('admin');
    responderTabla('ventas', () => ({ id: 'v1' }));
    await post('/api/ventas/v1/anular', { motivo: 'Error' });
    expect(rpc).toHaveBeenCalledWith('anular_venta', {
      p_venta_id: 'v1',
      p_motivo: 'Error',
      p_usuario_id: '11111111-1111-1111-1111-111111111111',
      p_usuario_nombre: 'Ana',
    });
  });
});
