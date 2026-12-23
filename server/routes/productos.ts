import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { asyncHandler, createHttpError } from '../lib/http';
import { leerTodo } from '../lib/paginar';
import { getSupabaseAdmin, unwrapSupabaseResult } from '../lib/supabase';
import {
  PRODUCTOS_SELECT,
  mapProductoFromDb,
  mapProductoToDb,
  validateProductoPayload,
  resolveCategoriasBulk,
  buildProductoRowBulk,
} from '../lib/productos';

const router = Router();

router.use(requireAuth);

const MAX_IMPORT = 1000;

// Consulta en lotes qué códigos ya existen (evita URLs gigantes con muchos `in`).
async function fetchCodigosExistentes(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  codigos: string[],
): Promise<Set<string>> {
  const existentes = new Set<string>();
  const CHUNK = 300;
  for (let i = 0; i < codigos.length; i += CHUNK) {
    const lote = codigos.slice(i, i + CHUNK);
    const rows = unwrapSupabaseResult(
      await supabase.from('productos').select('codigo_barra').in('codigo_barra', lote),
    ) as { codigo_barra: string }[];
    for (const r of rows) existentes.add(r.codigo_barra);
  }
  return existentes;
}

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

    const supabase = getSupabaseAdmin();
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

    const catMap = await resolveCategoriasBulk(
      supabase,
      validos.filter((p) => !p.categoryId).map((p) => String(p.category || '').trim()),
    );

    // Deduplicar por código dentro del archivo (la última fila gana).
    const porCodigo = new Map<string, Record<string, any>>();
    for (const p of validos) {
      const row = buildProductoRowBulk(p, catMap);
      porCodigo.set(row.codigo_barra, row);
    }
    const rows = Array.from(porCodigo.values());

    const existentes = await fetchCodigosExistentes(
      supabase,
      rows.map((r) => r.codigo_barra),
    );

    const nuevos = rows.filter((r) => !existentes.has(r.codigo_barra));
    // A los que ya existen no se les toca el stock (solo cambia por ventas,
    // ingresos, anulaciones o ajustes) ni el proveedor, que no viene en el CSV.
    const actualizados = rows
      .filter((r) => existentes.has(r.codigo_barra))
      .map(({ stock: _stock, proveedor_id: _proveedor, ...resto }) => resto);

    if (nuevos.length > 0) {
      unwrapSupabaseResult(await supabase.from('productos').insert(nuevos));
    }
    if (actualizados.length > 0) {
      unwrapSupabaseResult(
        await supabase.from('productos').upsert(actualizados, { onConflict: 'codigo_barra' }),
      );
    }

    res.status(200).json({ creados: nuevos.length, actualizados: actualizados.length, errores });
  }),
);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const supabase = getSupabaseAdmin();
    const productos = await leerTodo(() =>
      supabase.from('productos').select(PRODUCTOS_SELECT).order('nombre'),
    );

    res.status(200).json(productos.map(mapProductoFromDb));
  }),
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const supabase = getSupabaseAdmin();
    const productoDb = await mapProductoToDb(supabase, req.body);

    const producto = unwrapSupabaseResult(
      await supabase.from('productos').insert(productoDb).select(PRODUCTOS_SELECT).single(),
    );

    res.status(201).json(mapProductoFromDb(producto as any));
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const supabase = getSupabaseAdmin();
    const producto = unwrapSupabaseResult(
      await supabase.from('productos').select(PRODUCTOS_SELECT).eq('id', req.params.id).single(),
    );

    res.status(200).json(mapProductoFromDb(producto as any));
  }),
);

router.put(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const supabase = getSupabaseAdmin();
    // El stock no se edita aquí: pisaría las ventas hechas con el formulario abierto.
    const { stock: _stock, ...productoDb } = await mapProductoToDb(supabase, req.body);

    const producto = unwrapSupabaseResult(
      await supabase
        .from('productos')
        .update(productoDb)
        .eq('id', req.params.id)
        .select(PRODUCTOS_SELECT)
        .single(),
    );

    res.status(200).json(mapProductoFromDb(producto as any));
  }),
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const supabase = getSupabaseAdmin();
    unwrapSupabaseResult(await supabase.from('productos').delete().eq('id', req.params.id));
    res.status(200).json({ success: true });
  }),
);

router.post(
  '/:id/ajuste',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { stockVisto, stockContado } = req.body ?? {};
    const motivo = String(req.body?.motivo || '').trim();

    if (!Number.isInteger(stockVisto) || !Number.isInteger(stockContado) || stockContado < 0) {
      throw createHttpError(400, 'El stock contado debe ser un entero mayor o igual a cero');
    }
    if (!motivo) throw createHttpError(400, 'El motivo es obligatorio');

    const id = unwrapSupabaseResult(
      await getSupabaseAdmin().rpc('ajustar_stock', {
        p_producto_id: req.params.id,
        p_stock_visto: stockVisto,
        p_stock_contado: stockContado,
        p_motivo: motivo,
        p_usuario_id: req.user?.id,
        p_usuario_nombre: req.user?.name,
      }),
    );

    res.status(201).json({ id });
  }),
);

export default router;
