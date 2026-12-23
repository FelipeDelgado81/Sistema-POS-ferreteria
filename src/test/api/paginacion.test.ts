import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { consultas, reiniciar, responderTabla } from './supabaseFalso';
import { createApp } from '../../../server/app';

vi.mock('@supabase/supabase-js', () => import('./supabaseFalso'));

const app = createApp();
const get = (ruta: string) => request(app).get(ruta).set('Authorization', 'Bearer token');

// Imita a Supabase: nunca entrega más de 1.000 filas por consulta.
function tablaGrande(tabla: string, fila: (i: number) => object, total: number) {
  responderTabla(tabla, (llamadas) => {
    const [, desde, hasta] = (llamadas.find(([m]) => m === 'range') ?? ['', 0, 999]) as [string, number, number];
    const cantidad = Math.max(0, Math.min(total - desde, hasta - desde + 1, 1000));
    return Array.from({ length: cantidad }, (_, i) => fila(desde + i));
  });
}

beforeEach(reiniciar);

describe('listas de más de 1.000 filas', () => {
  it.each([999, 1000, 2500])('GET /api/productos entrega los %i productos', async (total) => {
    tablaGrande('productos', (i) => ({ id: `p${i}`, nombre: `Producto ${i}` }), total);
    const res = await get('/api/productos');
    expect(res.body).toHaveLength(total);
    expect(new Set(res.body.map((p: { id: string }) => p.id)).size).toBe(total);
  });

  it('pagina con un orden sin empates', async () => {
    tablaGrande('productos', (i) => ({ id: `p${i}` }), 1500);
    await get('/api/productos');
    for (const { llamadas } of consultas) {
      expect(llamadas.filter(([m]) => m === 'order').at(-1)).toEqual(['order', 'id']);
    }
  });

  it('GET /api/clientes entrega todos los clientes', async () => {
    tablaGrande('clientes', (i) => ({ id: `c${i}` }), 1200);
    expect((await get('/api/clientes')).body).toHaveLength(1200);
  });

  it('la caja suma todas las ventas', async () => {
    const ahora = new Date().toISOString();
    responderTabla('caja_diaria', () => [{ id: 'c1', fondo_inicial: 0, created_at: ahora, estado: 'abierta' }]);
    tablaGrande('ventas', (i) => ({ id: `v${i}`, fecha: ahora, total: 10, medio_pago: 'efectivo' }), 1500);
    expect((await get('/api/caja/actual')).body.ventasEfectivo).toBe(15000);
  });

  it('dashboard y reportes suman todas las ventas', async () => {
    const ahora = new Date().toISOString();
    tablaGrande('ventas', () => ({ fecha: ahora, total: 10 }), 1500);
    tablaGrande(
      'detalle_ventas',
      () => ({ cantidad: 1, total: 10, precio_compra_unitario: 4, ventas: { fecha: ahora } }),
      1500,
    );
    expect((await get('/api/dashboard')).body.ventasHoy).toBe(15000);
    const reporte = (await get('/api/reportes?periodo=hoy')).body;
    expect(reporte).toMatchObject({ ingresosBrutos: 15000, costoMercaderia: 6000 });
  });
});
