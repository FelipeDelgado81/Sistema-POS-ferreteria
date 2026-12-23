// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearBase, type Base } from './db';

let base: Base;
let productoId: string;

beforeAll(async () => {
  base = await crearBase();
}, 30000);

afterAll(async () => {
  await base?.db.close();
});

beforeEach(async () => {
  await base.db.exec('truncate productos cascade');
  productoId = await base.insertar(
    "insert into productos (codigo_barra, nombre, stock) values ('1', 'Martillo', 10) returning id",
  );
});

const ajustar = (visto: number, contado: number, motivo: string | null = 'Conteo') =>
  base.filas("select ajustar_stock($1::uuid, $2::int, $3::int, $4, null, 'Ana')", [
    productoId,
    visto,
    contado,
    motivo,
  ]);
const stock = async () => (await base.filas('select stock from productos'))[0].stock;

describe('ajustar_stock', () => {
  it('cambia el stock y deja registro', async () => {
    await ajustar(10, 7);
    expect(await stock()).toBe(7);
    expect(
      await base.filas('select stock_anterior, stock_nuevo, motivo, usuario_nombre from ajustes_stock'),
    ).toEqual([{ stock_anterior: 10, stock_nuevo: 7, motivo: 'Conteo', usuario_nombre: 'Ana' }]);
  });

  it('si el stock cambió mientras se contaba, no lo pisa', async () => {
    await expect(ajustar(12, 7)).rejects.toThrow('El stock cambió');
    expect(await stock()).toBe(10);
  });

  it.each([
    [-1, 'Conteo', 'El stock contado no puede ser negativo'],
    [5, ' ', 'El motivo es obligatorio'],
    [5, null, 'El motivo es obligatorio'],
  ])('rechaza contado %s con motivo %s', async (contado, motivo, error) => {
    await expect(ajustar(10, contado, motivo)).rejects.toThrow(error);
    expect(await base.contar('ajustes_stock')).toBe(0);
  });
});
