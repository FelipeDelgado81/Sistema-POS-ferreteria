// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { reiniciar } from './supabaseFalso';
import { createApp } from '../../../server/app';

vi.mock('@supabase/supabase-js', () => import('./supabaseFalso'));
vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const NO_EXISTE = '00000000-0000-0000-0000-000000000000';
let proveedorId: string;
let productoId: string;

const get = () => request(app).get('/api/ingresos').set('Authorization', 'Bearer token');
const post = (body: unknown) =>
  request(app).post('/api/ingresos').set('Authorization', 'Bearer token').send(body as object);
const ingreso = (cambios = {}) => ({
  proveedorId,
  fecha: '2026-05-20',
  numeroDocumento: ' F-001 ',
  notas: '',
  items: [{ productoId, cantidad: 5, costoUnitario: 3500 }],
  ...cambios,
});

beforeEach(async () => {
  reiniciar();
  vi.stubEnv('DATABASE_URL', 'postgres://prueba');
  await base.db.exec('truncate proveedores, productos, compras cascade');
  proveedorId = await base.insertar(
    "insert into proveedores (razon_social) values ('Proveedor Uno') returning id",
  );
  productoId = await base.insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_compra) values ('1', 'Martillo', 10, 3000) returning id",
  );
});

afterAll(() => base.db.close());

describe('/api/ingresos', () => {
  it.each(['get', 'post'] as const)('%s sin token responde 401', async (metodo) => {
    expect((await request(app)[metodo]('/api/ingresos')).status).toBe(401);
  });

  it('registra el ingreso, sube el stock y lo muestra en la lista', async () => {
    const res = await post(ingreso());
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String) });
    expect(await base.filas('select stock, precio_compra::int as costo from productos')).toEqual([
      { stock: 15, costo: 3500 },
    ]);

    expect((await get()).body).toEqual([
      {
        id: res.body.id,
        proveedorId,
        proveedorNombre: 'Proveedor Uno',
        fecha: '2026-05-20',
        numeroDocumento: 'F-001',
        notas: '',
        total: 17500,
        items: [{ productoId, productoNombre: 'Martillo', cantidad: 5, costoUnitario: 3500, total: 17500 }],
      },
    ]);
  });

  it('muestra la fecha de Chile aunque en UTC ya sea el día siguiente', async () => {
    // 23:30 del 20 de mayo en Chile
    await base.filas("insert into compras (fecha) values ('2026-05-21T03:30:00Z')");
    expect((await get()).body[0]).toMatchObject({
      fecha: '2026-05-20',
      proveedorNombre: 'Proveedor eliminado',
      items: [],
    });
  });

  it('muestra los 20 más recientes primero', async () => {
    await base.filas(
      "insert into compras (numero_documento, created_at) select i::text, now() + i * interval '1 minute' from generate_series(1, 25) i",
    );
    const numeros = (await get()).body.map((c: { numeroDocumento: string }) => c.numeroDocumento);
    expect(numeros).toHaveLength(20);
    expect(numeros[0]).toBe('25');
  });

  it('si un producto no existe, no guarda nada', async () => {
    const { items } = ingreso();
    const res = await post(ingreso({ items: [...items, { ...items[0], productoId: NO_EXISTE }] }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(`Producto no encontrado: ${NO_EXISTE}`);
    expect(await base.contar('compras')).toBe(0);
    expect((await base.filas('select stock from productos'))[0].stock).toBe(10);
  });

  // Se valida antes de consultar la base, por eso los ids pueden ser ficticios.
  const payload = { proveedorId: 'prov-1', items: [{ productoId: 'prod-1', cantidad: 5, costoUnitario: 3500 }] };
  const item = payload.items[0];
  it.each([
    ['sin proveedor', { ...payload, proveedorId: '' }, 'El proveedor es obligatorio'],
    ['sin productos', { ...payload, items: [] }, 'El ingreso debe tener al menos un producto'],
    ['item sin producto', { ...payload, items: [{ ...item, productoId: '' }] }, 'Cada item debe tener productoId'],
    ['item nulo', { ...payload, items: [null] }, 'Cada item debe tener productoId'],
    ['cantidad cero', { ...payload, items: [{ ...item, cantidad: 0 }] }, 'La cantidad debe ser un entero positivo'],
    ['cantidad decimal', { ...payload, items: [{ ...item, cantidad: 1.5 }] }, 'La cantidad debe ser un entero positivo'],
    ['costo negativo', { ...payload, items: [{ ...item, costoUnitario: -1 }] }, 'El costo unitario debe ser un monto válido'],
    ['costo ausente', { ...payload, items: [{ ...item, costoUnitario: null }] }, 'El costo unitario debe ser un monto válido'],
    ['fecha inválida', { ...payload, fecha: '2026-02-31' }, 'La fecha del ingreso no es válida'],
  ])('POST %s responde 400', async (_caso, body, mensaje) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(mensaje);
    expect(await base.contar('compras')).toBe(0);
  });
});
