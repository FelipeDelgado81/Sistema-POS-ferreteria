import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

// Solo se reemplaza el cliente de Supabase; Express, la autenticación y la
// validación son los reales.
const { rpc, consulta, getUser } = vi.hoisted(() => {
  const consulta = {
    select: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
  };
  return { rpc: vi.fn(), consulta, getUser: vi.fn() };
});

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ rpc, from: () => consulta, auth: { getUser } }),
}));

import { createApp } from '../../../server/app';

const app = createApp();

const filaCompra = {
  id: 'compra-1',
  proveedor_id: 'prov-1',
  // 23:30 del 20 de mayo en Chile
  fecha: '2026-05-21T03:30:00+00:00',
  numero_documento: 'F-001',
  notas: null,
  total: '17500.00',
  proveedores: { razon_social: 'Proveedor Uno' },
  detalle_compras: [
    {
      producto_id: 'prod-1',
      cantidad: 5,
      costo_unitario: '3500.00',
      total: '17500.00',
      productos: { nombre: 'Martillo' },
    },
  ],
};

const ingresoEsperado = {
  id: 'compra-1',
  proveedorId: 'prov-1',
  proveedorNombre: 'Proveedor Uno',
  fecha: '2026-05-20',
  numeroDocumento: 'F-001',
  notas: '',
  total: 17500,
  items: [
    { productoId: 'prod-1', productoNombre: 'Martillo', cantidad: 5, costoUnitario: 3500, total: 17500 },
  ],
};

const payload = {
  proveedorId: 'prov-1',
  fecha: '2026-05-20',
  numeroDocumento: 'F-001',
  notas: '',
  items: [{ productoId: 'prod-1', cantidad: 5, costoUnitario: 3500 }],
};

const post = (body: unknown) =>
  request(app).post('/api/ingresos').set('Authorization', 'Bearer token').send(body as object);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SUPABASE_URL', 'http://localhost');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'clave-de-prueba');
  getUser.mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.cl', app_metadata: { role: 'admin' } } }, error: null });
  consulta.select.mockReturnValue(consulta);
  consulta.order.mockReturnValue(consulta);
  consulta.limit.mockResolvedValue({ data: [filaCompra], error: null });
  rpc.mockResolvedValue({ data: 'compra-1', error: null });
});

describe('/api/ingresos', () => {
  it.each(['get', 'post'] as const)('%s sin token responde 401', async (metodo) => {
    const res = await request(app)[metodo]('/api/ingresos');
    expect(res.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('GET devuelve los ingresos con la fecha de Chile', async () => {
    const res = await request(app).get('/api/ingresos').set('Authorization', 'Bearer token');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([ingresoEsperado]);
  });

  it('POST registra el ingreso y devuelve su id', async () => {
    const res = await post(payload);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 'compra-1' });
    expect(rpc).toHaveBeenCalledWith('registrar_ingreso', {
      p_proveedor_id: 'prov-1',
      p_items: [{ producto_id: 'prod-1', cantidad: 5, costo_unitario: 3500 }],
      p_fecha: '2026-05-20',
      p_numero_documento: 'F-001',
      p_notas: null,
    });
  });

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
    expect(rpc).not.toHaveBeenCalled();
  });

  it('POST informa el error de la base', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Producto no encontrado: x' } });
    const res = await post(payload);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Producto no encontrado: x');
  });
});
