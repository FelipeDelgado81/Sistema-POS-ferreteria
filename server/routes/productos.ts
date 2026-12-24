import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { esCantidad } from '../lib/cantidades';
import { consultar, consultarUna } from '../lib/db';
import { asyncHandler, createHttpError } from '../lib/http';
import {
  mapProductoFromDb,
  productoToDb,
  resolverCategorias,
  selectProductos,
  validateProductoPayload,
} from '../lib/productos';

const router = Router();

router.use(requireAuth);

const MAX_IMPORT = 1000;

const COLUMNAS = `codigo_barra, nombre, descripcion, categoria_id, proveedor_id, precio_compra,
  precio_venta_minorista, precio_venta_mayorista, unidad, stock, stock_minimo, activo`;

// Convierte un arreglo JSON ($1) en filas con los tipos de la tabla.
const FILAS = `select ${COLUMNAS} from jsonb_populate_recordset(null::productos, $1::jsonb)`;

const NO_ENCONTRADO = 'Producto no encontrado';

router.post(
  '/bulk',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const productos = req.body?.productos;
    if (!Array.isArray(productos) || productos.length === 0) {
      throw createHttpError(400, 'Debe enviar al menos un producto para importar');
    }
    if (productos.length > MAX_IMPORT) {
      throw createHttpError(400, `Máximo ${MAX_IMPORT} productos por importación`);
    }

    const errores: { fila: number; mensaje: string }[] = [];
    const validos: Record<string, any>[] = [];

    productos.forEach((p: Record<string, any>, i: number) => {
      try {
        validateProductoPayload(p);
        validos.push(p);
      } catch (err) {
        errores.push({ fila: i + 1, mensaje: err instanceof Error ? err.message : 'Fila inválida' });
      }
    });

    if (validos.length === 0) {
      res.status(200).json({ creados: 0, actualizados: 0, errores });
      return;
    }

    const categorias = await resolverCategorias(validos);

    // Deduplicar por código dentro del archivo (la última fila gana).
    const porCodigo = new Map(validos.map((p) => [String(p.code).trim(), p]));

    // Lo que el archivo no trae se completa con lo que ya tenía el producto.
    const existentes = await consultar(`${selectProductos()} where p.codigo_barra = any($1::text[])`, [
      [...porCodigo.keys()],
    ]);
    const anteriores = new Map(existentes.map((p) => [p.codigo_barra, mapProductoFromDb(p)]));
    const productosDb = [...porCodigo].map(([codigo, p]) => {
      const traidos = Object.fromEntries(Object.entries(p).filter(([, valor]) => valor != null));
      return productoToDb({ ...anteriores.get(codigo), ...traidos }, categorias);
    });

    // A los que ya existen no se les toca el stock (solo cambia por ventas,
    // ingresos, anulaciones o ajustes) ni el proveedor, que no viene en el CSV.
    // xmax vale 0 solo en las filas recién creadas.
    const filas = await consultar<{ creado: boolean }>(
      `insert into productos (${COLUMNAS}) ${FILAS}
       on conflict (codigo_barra) do update set
         nombre = excluded.nombre,
         descripcion = excluded.descripcion,
         categoria_id = excluded.categoria_id,
         precio_compra = excluded.precio_compra,
         precio_venta_minorista = excluded.precio_venta_minorista,
         precio_venta_mayorista = excluded.precio_venta_mayorista,
         unidad = excluded.unidad,
         stock_minimo = excluded.stock_minimo,
         activo = excluded.activo
       returning xmax = 0 as creado`,
      [JSON.stringify(productosDb)],
    );
    const creados = filas.filter((f) => f.creado).length;

    res.status(200).json({ creados, actualizados: filas.length - creados, errores });
  }),
);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const productos = await consultar(`${selectProductos()} order by p.nombre, p.id`);
    res.status(200).json(productos.map(mapProductoFromDb));
  }),
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    validateProductoPayload(req.body);
    const producto = productoToDb(req.body, await resolverCategorias([req.body]));

    const [fila] = await consultar(
      `with nuevo as (insert into productos (${COLUMNAS}) ${FILAS} returning *)
       ${selectProductos('nuevo')}`,
      [JSON.stringify([producto])],
    );

    res.status(201).json(mapProductoFromDb(fila));
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const fila = await consultarUna(`${selectProductos()} where p.id = $1`, [req.params.id], NO_ENCONTRADO);
    res.status(200).json(mapProductoFromDb(fila));
  }),
);

router.put(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    // El formulario trae el stock, que aquí no se usa y puede ser negativo.
    validateProductoPayload({ ...req.body, stock: 0 });
    const p = productoToDb(req.body, await resolverCategorias([req.body]));

    // El stock no se edita aquí: pisaría las ventas hechas con el formulario abierto.
    const fila = await consultarUna(
      `with editado as (
         update productos set
           codigo_barra = $2, nombre = $3, descripcion = $4, categoria_id = $5, proveedor_id = $6,
           precio_compra = $7, precio_venta_minorista = $8, precio_venta_mayorista = $9,
           stock_minimo = $10, activo = $11, unidad = $12
         where id = $1
         returning *
       )
       ${selectProductos('editado')}`,
      [
        req.params.id, p.codigo_barra, p.nombre, p.descripcion, p.categoria_id, p.proveedor_id,
        p.precio_compra, p.precio_venta_minorista, p.precio_venta_mayorista, p.stock_minimo, p.activo,
        p.unidad,
      ],
      NO_ENCONTRADO,
    );

    res.status(200).json(mapProductoFromDb(fila));
  }),
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    await consultarUna('delete from productos where id = $1 returning id', [req.params.id], NO_ENCONTRADO);
    res.status(200).json({ success: true });
  }),
);

router.post(
  '/:id/ajuste',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { stockVisto, stockContado } = req.body ?? {};
    const motivo = String(req.body?.motivo || '').trim();

    if (!Number.isFinite(stockVisto) || (stockContado !== 0 && !esCantidad(stockContado))) {
      throw createHttpError(400, 'El stock contado debe ser cero o más, con hasta 3 decimales');
    }
    if (!motivo) throw createHttpError(400, 'El motivo es obligatorio');

    const [{ id }] = await consultar('select ajustar_stock($1, $2, $3, $4, $5, $6) as id', [
      req.params.id, stockVisto, stockContado, motivo, req.user?.id, req.user?.name,
    ]);

    res.status(201).json({ id });
  }),
);

export default router;
