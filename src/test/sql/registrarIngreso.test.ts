// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearBase, type Base } from './db';

let base: Base;
let proveedorId: string;
let martilloId: string;
let clavosId: string;

function registrar(items: unknown, fecha: string | null = null, proveedor: string | null = proveedorId) {
  return base.insertar(
    `select registrar_ingreso($1::uuid, $2::jsonb, $3::date, ' F-001 ', ' nota ') as id`,
    [proveedor, JSON.stringify(items), fecha],
  );
}

async function producto(id: string) {
  const [p] = await base.filas<{ stock: number; precio_compra: string }>(
    'select stock::float, precio_compra from productos where id = $1',
    [id],
  );
  return { stock: p.stock, precioCompra: Number(p.precio_compra) };
}

beforeAll(async () => {
  base = await crearBase();
}, 30000);

afterAll(async () => {
  await base?.db.close();
});

beforeEach(async () => {
  await base.db.exec('truncate compras, productos, proveedores cascade');
  proveedorId = await base.insertar(
    "insert into proveedores (razon_social) values ('Proveedor Uno') returning id",
  );
  martilloId = await base.insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_compra) values ('1', 'Martillo', 10, 3000) returning id",
  );
  clavosId = await base.insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_compra) values ('2', 'Clavos', 5, 100) returning id",
  );
});

describe('registrar_ingreso', () => {
  it('guarda la compra y su detalle con varios productos', async () => {
    const id = await registrar([
      { producto_id: martilloId, cantidad: 4, costo_unitario: 3500 },
      { producto_id: clavosId, cantidad: 10, costo_unitario: 120 },
    ]);

    const [compra] = await base.filas('select * from compras where id = $1', [id]);
    expect(compra).toMatchObject({
      proveedor_id: proveedorId,
      numero_documento: 'F-001',
      notas: 'nota',
      total: '15200.00',
    });

    const detalle = await base.filas(
      'select producto_id, cantidad::float, costo_unitario, total from detalle_compras where compra_id = $1 order by total desc',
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
      await base.filas('select producto_id, proveedor_id, precio_compra from historial_precios_compra'),
    ).toEqual([{ producto_id: martilloId, proveedor_id: proveedorId, precio_compra: '3500.00' }]);
  });

  it('con costo cero suma stock pero conserva el precio y no crea historial', async () => {
    await registrar([{ producto_id: martilloId, cantidad: 2, costo_unitario: 0 }]);
    expect(await producto(martilloId)).toEqual({ stock: 12, precioCompra: 3000 });
    expect(await base.contar('historial_precios_compra')).toBe(0);
  });

  it('si un producto no existe, no guarda nada', async () => {
    await expect(
      registrar([
        { producto_id: martilloId, cantidad: 4, costo_unitario: 3500 },
        { producto_id: proveedorId, cantidad: 1, costo_unitario: 10 },
      ]),
    ).rejects.toThrow('Producto no encontrado');

    expect(await producto(martilloId)).toEqual({ stock: 10, precioCompra: 3000 });
    expect(await base.contar('compras')).toBe(0);
    expect(await base.contar('historial_precios_compra')).toBe(0);
  });

  it('recibe decimales solo si el producto se mide o se pesa', async () => {
    const items = [{ producto_id: clavosId, cantidad: 2.75, costo_unitario: 1000 }];
    await expect(registrar(items)).rejects.toThrow('"Clavos" se maneja en unidades enteras');
    await base.db.exec("update productos set unidad = 'kilo' where codigo_barra = '2'");
    await registrar(items);
    expect((await producto(clavosId)).stock).toBe(7.75);
    expect((await base.filas('select total from compras'))[0].total).toBe('2750.00');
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
    const [{ dia }] = await base.filas<{ dia: string }>(
      "select (fecha at time zone 'America/Santiago')::date::text as dia from compras where id = $1",
      [id],
    );
    expect(dia).toBe('2026-05-20');
  });
});
