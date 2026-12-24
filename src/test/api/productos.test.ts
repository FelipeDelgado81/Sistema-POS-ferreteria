import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { consultas, reiniciar, responderTabla, rpc, usarRol } from './supabaseFalso';
import { createApp } from '../../../server/app';

vi.mock('@supabase/supabase-js', () => import('./supabaseFalso'));

const app = createApp();
const enviar = (metodo: 'post' | 'put', ruta: string, body: object) =>
  request(app)[metodo](ruta).set('Authorization', 'Bearer token').send(body);
const escrito = (metodo: string) =>
  consultas
    .filter((c) => c.tabla === 'productos')
    .flatMap((c) => c.llamadas)
    .filter(([m]) => m === metodo)
    .map(([, datos]) => datos as any);

const producto = { code: '1', name: 'Martillo', category: 'Herramientas', categoryId: 'cat', stock: 7 };

beforeEach(() => {
  reiniciar();
  responderTabla('categorias', () => [{ id: 'cat', nombre: 'Herramientas' }]);
});

describe('stock de productos', () => {
  it('al crear guarda el stock inicial', async () => {
    responderTabla('productos', () => ({ id: 'p1' }));
    await enviar('post', '/api/productos', producto);
    expect(escrito('insert')[0].stock).toBe(7);
  });

  it('al editar no envía el stock', async () => {
    responderTabla('productos', () => ({ id: 'p1' }));
    await enviar('put', '/api/productos/p1', producto);
    expect(escrito('update')[0]).toMatchObject({ nombre: 'Martillo' });
    expect(escrito('update')[0]).not.toHaveProperty('stock');
  });

  it('al importar, solo los productos nuevos reciben stock', async () => {
    responderTabla('productos', () => [{ codigo_barra: '1' }]);
    const res = await enviar('post', '/api/productos/bulk', {
      productos: [producto, { ...producto, code: '2' }],
    });
    expect(res.body).toMatchObject({ creados: 1, actualizados: 1 });
    expect(escrito('insert')[0]).toEqual([expect.objectContaining({ codigo_barra: '2', stock: 7 })]);
    const [[existente]] = escrito('upsert');
    expect(existente.codigo_barra).toBe('1');
    expect(existente).not.toHaveProperty('stock');
    expect(existente).not.toHaveProperty('proveedor_id');
  });
});

describe('POST /api/productos/:id/ajuste', () => {
  const ajuste = { stockVisto: 7, stockContado: 5, motivo: ' Conteo ' };

  it('registra el ajuste con su motivo y usuario', async () => {
    const res = await enviar('post', '/api/productos/p1/ajuste', ajuste);
    expect(res.status).toBe(201);
    expect(rpc).toHaveBeenCalledWith('ajustar_stock', {
      p_producto_id: 'p1',
      p_stock_visto: 7,
      p_stock_contado: 5,
      p_motivo: 'Conteo',
      p_usuario_id: 'usuario-1',
      p_usuario_nombre: 'Ana',
    });
  });

  it.each([{ motivo: ' ' }, { stockContado: -1 }, { stockContado: 1.5 }, { stockVisto: null }])(
    'rechaza %o',
    async (cambio) => {
      const res = await enviar('post', '/api/productos/p1/ajuste', { ...ajuste, ...cambio });
      expect(res.status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it('un vendedor no puede ajustar', async () => {
    usarRol('seller');
    expect((await enviar('post', '/api/productos/p1/ajuste', ajuste)).status).toBe(403);
  });
});
