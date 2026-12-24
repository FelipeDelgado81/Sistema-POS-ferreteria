// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { crearBase, type Base } from './db';

let base: Base;
let productoId: string;

beforeAll(async () => {
  base = await crearBase();
}, 30000);
afterAll(() => base?.db.close());

beforeEach(async () => {
  await base.db.exec('truncate ventas, productos, caja_diaria cascade; insert into caja_diaria default values');
  productoId = await base.insertar(
    "insert into productos (codigo_barra, nombre, stock, precio_venta_minorista) values ('1', 'Martillo', 1, 1000) returning id",
  );
});

const linea = (cantidad: number, sinStock = false) => ({ producto_id: productoId, cantidad, sin_stock: sinStock });
const vender = (...items: object[]) =>
  base.insertar("select procesar_venta(p_items => $1::jsonb, p_medio_pago => 'tarjeta') as id", [JSON.stringify(items)]);
const stock = async () => (await base.filas('select stock::float from productos'))[0].stock;
const porContar = () => base.filas('select cantidad::float from productos_por_contar()');

it('con la confirmación vende más de lo que figura y deja anotado cuánto faltaba', async () => {
  await vender(linea(3, true));
  expect(await stock()).toBe(-2);
  expect(await base.filas('select cantidad::float, sin_stock::float from detalle_ventas')).toEqual([{ cantidad: 3, sin_stock: 2 }]);
  expect(await porContar()).toEqual([{ cantidad: 2 }]);
});

it('si alcanza el stock, la confirmación no deja nada por contar', async () => {
  await vender(linea(1, true));
  expect(await stock()).toBe(0);
  expect(await porContar()).toEqual([]);
});

it('el mismo producto en dos líneas no se salta el aviso', async () => {
  await expect(vender(linea(1), linea(1))).rejects.toThrow('Stock insuficiente para Martillo');
  expect(await stock()).toBe(1);
});

it('sigue por contar aunque llegue mercadería, hasta que alguien lo cuenta', async () => {
  await vender(linea(3, true));
  await base.db.exec('update productos set stock = 8');
  expect(await porContar()).toHaveLength(1);
  // Contar y encontrar lo mismo también lo resuelve.
  await base.filas("select ajustar_stock($1::uuid, 8, 8, 'Conteo')", [productoId]);
  expect(await porContar()).toEqual([]);
});

it('al anular la venta el stock vuelve a como estaba y no queda nada por contar', async () => {
  const id = await vender(linea(3, true));
  await base.filas('select anular_venta($1::uuid)', [id]);
  expect(await stock()).toBe(1);
  expect(await porContar()).toEqual([]);
});
