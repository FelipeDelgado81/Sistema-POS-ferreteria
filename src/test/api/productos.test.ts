// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { base } from './pgFalso';
import { COOKIE, reiniciar, usarRol } from './sesionPrueba';
import { createApp } from '../../../server/app';

vi.mock('pg', () => import('./pgFalso'));

const app = createApp();
const llamar = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, body?: object) => {
  const req = request(app)[metodo](`/api/productos${ruta}`).set('Cookie', COOKIE);
  return body ? req.send(body) : req;
};

const martillo = {
  code: '1',
  name: 'Martillo',
  category: 'Herramientas',
  priceBuy: 3000,
  priceRetail: 5990,
  priceWholesale: 4990,
  stock: 7,
  minStock: 2,
};
const NO_EXISTE = '00000000-0000-0000-0000-000000000000';

const crear = async (cambios = {}) => (await llamar('post', '', { ...martillo, ...cambios })).body;
const enBase = async (code = '1') =>
  (await base.filas('select *, stock::float as stock from productos where codigo_barra = $1', [code]))[0];

beforeEach(async () => {
  await reiniciar();
  await base.db.exec("truncate productos, proveedores cascade; delete from categorias where nombre = 'Jardín'");
});

afterAll(() => base.db.close());

describe('crear y leer productos', () => {
  it('guarda el producto y lo devuelve con su categoría y números', async () => {
    const res = await llamar('post', '', martillo);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ...martillo, description: '', proveedorId: null, active: true });
    expect((await llamar('get', `/${res.body.id}`)).body).toEqual(res.body);
  });

  it('sin decir la unidad se vende por unidad entera; por metro guarda decimales', async () => {
    expect(await crear({ stock: 7.4 })).toMatchObject({ unidad: 'unidad', stock: 7 });
    const cable = { code: '2', unidad: 'metro', stock: 12.345, minStock: 2.5 };
    const { id } = await crear(cable);
    expect((await llamar('get', `/${id}`)).body).toMatchObject(cable);
    const editado = await llamar('put', `/${id}`, { ...martillo, ...cable, unidad: 'kilo', minStock: 1.5 });
    expect(editado.body).toMatchObject({ unidad: 'kilo', stock: 12.345, minStock: 1.5 });
  });

  it('crea la categoría si no existe', async () => {
    expect((await crear({ category: 'Jardín' })).category).toBe('Jardín');
    expect((await crear({ code: '2', category: 'Jardín' })).category).toBe('Jardín');
  });

  it('rechaza un código repetido con un mensaje entendible', async () => {
    await crear();
    const res = await llamar('post', '', martillo);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Ya existe un registro con ese código o nombre');
  });

  it.each([{ priceRetail: 'abc' }, { stock: -1 }, { name: ' ' }, { category: '' }, { unidad: 'docena' }])(
    'rechaza datos inválidos: %o',
    async (cambio) => {
      expect((await llamar('post', '', { ...martillo, ...cambio })).status).toBe(400);
      expect(await base.contar('productos')).toBe(0);
    },
  );

  it('trata el texto como dato, no como SQL', async () => {
    const name = "x'); drop table productos; --";
    expect((await crear({ name })).name).toBe(name);
    expect(await base.contar('productos')).toBe(1);
  });

  it('lista ordenado por nombre y sin límite de 1.000', async () => {
    await base.db.exec(
      "insert into productos (codigo_barra, nombre) select 'c' || i, 'P' || lpad(i::text, 5, '0') from generate_series(1, 2500) i",
    );
    const { body } = await llamar('get', '');
    expect(body).toHaveLength(2500);
    expect(body[0].name).toBe('P00001');
    expect(body[2499].name).toBe('P02500');
  });
});

describe('editar y borrar', () => {
  it('cambia los datos pero no el stock', async () => {
    const { id } = await crear();
    const res = await llamar('put', `/${id}`, { ...martillo, name: 'Mazo', stock: 99 });
    expect(res.body).toMatchObject({ name: 'Mazo', stock: 7 });
  });

  it('se puede editar un producto que quedó con stock negativo', async () => {
    const { id } = await crear();
    await base.db.exec('update productos set stock = -2');
    const res = await llamar('put', `/${id}`, { ...martillo, name: 'Mazo', stock: -2 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Mazo', stock: -2 });
  });

  it('permite cambiar la categoría aunque el formulario traiga el id anterior', async () => {
    const producto = await crear();
    const res = await llamar('put', `/${producto.id}`, { ...producto, category: 'Pintura' });
    expect(res.body.category).toBe('Pintura');
  });

  it.each(['get', 'put', 'delete'] as const)('%s de un producto que no existe da 404', async (metodo) => {
    const res = await llamar(metodo, `/${NO_EXISTE}`, metodo === 'put' ? martillo : undefined);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Producto no encontrado');
  });

  it('borra un producto', async () => {
    const { id } = await crear();
    expect((await llamar('delete', `/${id}`)).body).toEqual({ success: true });
    expect(await base.contar('productos')).toBe(0);
  });

  it('explica por qué no borra un producto con ingresos', async () => {
    const { id } = await crear();
    const compra = await base.insertar('insert into compras (total) values (0) returning id');
    await base.filas(
      'insert into detalle_compras (compra_id, producto_id, cantidad, costo_unitario, total) values ($1, $2, 1, 1, 1)',
      [compra, id],
    );
    const res = await llamar('delete', `/${id}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No se puede completar: hay otros registros relacionados');
  });
});

describe('importar', () => {
  it('crea los nuevos y actualiza los existentes sin tocar stock ni proveedor', async () => {
    const proveedorId = await base.insertar(
      "insert into proveedores (razon_social) values ('Prov') returning id",
    );
    await crear({ proveedorId });
    const res = await llamar('post', '/bulk', {
      productos: [
        { ...martillo, name: 'Martillo nuevo', stock: 50 },
        { ...martillo, code: '2', category: 'Jardín', stock: 4 },
        { ...martillo, code: '3', priceBuy: -1 },
      ],
    });
    expect(res.body).toMatchObject({ creados: 1, actualizados: 1 });
    expect(res.body.errores).toEqual([{ fila: 3, mensaje: expect.stringContaining('priceBuy') }]);
    expect(await enBase('1')).toMatchObject({ nombre: 'Martillo nuevo', stock: 7, proveedor_id: proveedorId });
    expect(await enBase('2')).toMatchObject({ stock: 4 });
  });

  it('un archivo sin la columna de unidad no cambia la que ya tenía el producto', async () => {
    await crear({ unidad: 'metro' });
    await llamar('post', '/bulk', { productos: [{ ...martillo, minStock: 2.5 }] });
    expect((await llamar('get', '')).body).toMatchObject([{ unidad: 'metro', minStock: 2.5 }]);
  });

  it('conserva todo lo que el archivo no trae', async () => {
    const antes = await crear({ description: 'Con mango' });
    await base.db.exec('update productos set activo = false');
    const { code, name, category } = martillo;
    await llamar('post', '/bulk', { productos: [{ code, name, category, priceRetail: 6490 }] });
    expect((await llamar('get', '')).body).toEqual([{ ...antes, priceRetail: 6490, active: false }]);
  });

  it('un cero escrito en el archivo sí cambia el precio', async () => {
    await crear();
    await llamar('post', '/bulk', { productos: [{ ...martillo, priceWholesale: 0 }] });
    expect((await llamar('get', '')).body).toMatchObject([{ priceBuy: 3000, priceWholesale: 0 }]);
  });

  it('si un código se repite en el archivo, gana la última fila', async () => {
    const res = await llamar('post', '/bulk', { productos: [martillo, { ...martillo, name: 'Último' }] });
    expect(res.body).toMatchObject({ creados: 1, actualizados: 0 });
    expect((await enBase()).nombre).toBe('Último');
  });
});

describe('ajustar stock', () => {
  const ajuste = { stockVisto: 7, stockContado: 5, motivo: ' Conteo ' };

  it('cambia el stock y registra motivo y usuario', async () => {
    const { id } = await crear();
    const res = await llamar('post', `/${id}/ajuste`, ajuste);
    expect(res.status).toBe(201);
    expect((await enBase()).stock).toBe(5);
    expect(await base.filas('select id, motivo, usuario_nombre from ajustes_stock')).toEqual([
      { id: res.body.id, motivo: 'Conteo', usuario_nombre: 'Ana' },
    ]);
  });

  it('muestra el motivo si la base lo rechaza', async () => {
    const { id } = await crear();
    const res = await llamar('post', `/${id}/ajuste`, { ...ajuste, stockVisto: 9 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('El stock cambió a 7 mientras ajustabas. Vuelve a contar');
  });

  it.each([{ motivo: ' ' }, { stockContado: -1 }, { stockContado: 1.5 }, { stockVisto: null }])(
    'rechaza %o',
    async (cambio) => {
      const { id } = await crear();
      expect((await llamar('post', `/${id}/ajuste`, { ...ajuste, ...cambio })).status).toBe(400);
      expect((await enBase()).stock).toBe(7);
    },
  );
});

it('un vendedor puede ver productos, pero no cambiarlos', async () => {
  const { id } = await crear();
  await usarRol('seller');
  expect((await llamar('get', '')).body).toHaveLength(1);
  expect((await llamar('put', `/${id}`, martillo)).status).toBe(403);
  expect((await llamar('post', `/${id}/ajuste`, {})).status).toBe(403);
});

it('si la base no responde, no muestra detalles internos', async () => {
  const aviso = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(base.db, 'query').mockRejectedValueOnce(
    Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }),
  );
  const res = await llamar('get', '');
  expect(res.status).toBe(500);
  expect(res.body).toEqual({ error: 'No se pudo consultar la base de datos' });
  expect(aviso).toHaveBeenCalled();
});
