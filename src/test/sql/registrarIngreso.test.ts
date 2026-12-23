// @vitest-environment node
//
// Prueba la función SQL en un PostgreSQL real que corre en memoria (PGlite).
// No se conecta a Supabase.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const leer = (ruta: string) => readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n');

let db: PGlite;
let proveedorId: string;
let martilloId: string;
let clavosId: string;

async function filas<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}

async function insertar(sql: string, params: unknown[] = []) {
  return (await filas<{ id: string }>(sql, params))[0].id;
}

function registrar(items: unknown, fecha: string | null = null, proveedor: string | null = proveedorId) {
  return insertar(
    `select registrar_ingreso($1::uuid, $2::jsonb, $3::date, ' F-001 ', ' nota ') as id`,
    [proveedor, JSON.stringify(items), fecha],
  );
}

async function producto(id: string) {
  const [p] = await filas<{ stock: number; precio_compra: string }>(
    'select stock, precio_compra from productos where id = $1',
    [id],
  );
  return { stock: p.stock, precioCompra: Number(p.precio_compra) };
}

async function contar(tabla: string) {
  return (await filas<{ n: number }>(`select count(*)::int as n from ${tabla}`))[0].n;
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(leer('supabase/schema.sql'));
  await db.exec("set timezone = 'UTC'");
}, 30000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec('truncate compras, productos, proveedores cascade');
  proveedorId = await insertar(
    "insert into proveedores (razon_social) values ('Proveedor Uno') returning id",
  );
  martilloId = await insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_compra) values ('1', 'Martillo', 10, 3000) returning id",
  );
  clavosId = await insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_compra) values ('2', 'Clavos', 5, 100) returning id",
  );
});

describe('registrar_ingreso', () => {
  it('guarda la compra y su detalle con varios productos', async () => {
    const id = await registrar([
      { producto_id: martilloId, cantidad: 4, costo_unitario: 3500 },
      { producto_id: clavosId, cantidad: 10, costo_unitario: 120 },
    ]);

    const [compra] = await filas('select * from compras where id = $1', [id]);
    expect(compra).toMatchObject({
      proveedor_id: proveedorId,
      numero_documento: 'F-001',
      notas: 'nota',
      total: '15200.00',
    });

    const detalle = await filas(
      'select producto_id, cantidad, costo_unitario, total from detalle_compras where compra_id = $1 order by total desc',
      [id],
    );
    expect(detalle).toEqual([
      { producto_id: martilloId, cantidad: 4, costo_unitario: '3500.00', total: '14000.00' },
      { producto_id: clavosId, cantidad: 10, costo_unitario: '120.00', total: '1200.00' },
    ]);
  });

  it('suma el stock y actualiza el precio de compra', async () => {
    await registrar([{ producto_id: martilloId, cantidad: 4, costo_unitario: 3500 }]);
    expect(await producto(martilloId)).toEqual({ stock: 14, precioCompra: 3500 });
  });

  it('guarda el historial de precios con el proveedor', async () => {
    await registrar([{ producto_id: martilloId, cantidad: 1, costo_unitario: 3500 }]);
    expect(
      await filas('select producto_id, proveedor_id, precio_compra from historial_precios_compra'),
    ).toEqual([{ producto_id: martilloId, proveedor_id: proveedorId, precio_compra: '3500.00' }]);
  });

  it('con costo cero suma stock pero conserva el precio y no crea historial', async () => {
    await registrar([{ producto_id: martilloId, cantidad: 2, costo_unitario: 0 }]);
    expect(await producto(martilloId)).toEqual({ stock: 12, precioCompra: 3000 });
    expect(await contar('historial_precios_compra')).toBe(0);
  });

  it('si un producto no existe, no guarda nada', async () => {
    await expect(
      registrar([
        { producto_id: martilloId, cantidad: 4, costo_unitario: 3500 },
        { producto_id: proveedorId, cantidad: 1, costo_unitario: 10 },
      ]),
    ).rejects.toThrow('Producto no encontrado');

    expect(await producto(martilloId)).toEqual({ stock: 10, precioCompra: 3000 });
    expect(await contar('compras')).toBe(0);
    expect(await contar('historial_precios_compra')).toBe(0);
  });

  it.each([0, -1, null])('rechaza la cantidad %s', async (cantidad) => {
    await expect(
      registrar([{ producto_id: martilloId, cantidad, costo_unitario: 10 }]),
    ).rejects.toThrow('La cantidad debe ser mayor a cero');
  });

  it.each([-1, null])('rechaza el costo %s', async (costo) => {
    await expect(
      registrar([{ producto_id: martilloId, cantidad: 1, costo_unitario: costo }]),
    ).rejects.toThrow('El costo unitario no puede ser negativo');
  });

  it('rechaza un ingreso sin productos', async () => {
    await expect(registrar([])).rejects.toThrow('El ingreso no contiene productos');
  });

  it('rechaza un proveedor inexistente', async () => {
    await expect(
      registrar([{ producto_id: martilloId, cantidad: 1, costo_unitario: 10 }], null, martilloId),
    ).rejects.toThrow('Proveedor no encontrado');
  });

  it('interpreta la fecha en hora de Chile', async () => {
    const id = await registrar(
      [{ producto_id: martilloId, cantidad: 1, costo_unitario: 10 }],
      '2026-05-20',
    );
    const [{ dia }] = await filas<{ dia: string }>(
      "select (fecha at time zone 'America/Santiago')::date::text as dia from compras where id = $1",
      [id],
    );
    expect(dia).toBe('2026-05-20');
  });

  it('solo service_role puede ejecutarla', async () => {
    const [permisos] = await filas(`
      select has_function_privilege('anon', oid, 'execute') as anon,
             has_function_privilege('authenticated', oid, 'execute') as authenticated,
             has_function_privilege('service_role', oid, 'execute') as service_role
      from pg_proc where proname = 'registrar_ingreso'`);
    expect(permisos).toEqual({ anon: false, authenticated: false, service_role: true });
  });

  it('la migración 0003 y schema.sql tienen la misma función', () => {
    const migracion = leer('supabase/migrations/0003_registrar_ingreso.sql');
    const funcion = migracion.slice(migracion.indexOf('create or replace function')).trim();
    expect(funcion).toContain('registrar_ingreso');
    expect(leer('supabase/schema.sql')).toContain(funcion);
  });
});
