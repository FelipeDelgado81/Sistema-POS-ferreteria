import { redondearCantidad } from './cantidades';
import { consultar } from './db';
import { createHttpError } from './http';

type Row = Record<string, any>;
type Payload = Record<string, any>;

const UNIDADES = ['unidad', 'metro', 'kilo', 'litro'];

// Productos con el nombre de su categoría. `origen` permite leer la fila que
// devuelve un insert o update.
export const selectProductos = (origen = 'productos') => `
  select p.*, c.nombre as categoria, r.cantidad as por_contar, r.desde as por_contar_desde
  from ${origen} p
  left join categorias c on c.id = p.categoria_id
  left join productos_por_contar() r on r.producto_id = p.id
`;

export function mapProductoFromDb(row: Row) {
  return {
    id: row.id,
    code: row.codigo_barra,
    name: row.nombre,
    description: row.descripcion || '',
    categoryId: row.categoria_id || null,
    category: row.categoria || '',
    proveedorId: row.proveedor_id || null,
    priceBuy: Number(row.precio_compra || 0),
    priceRetail: Number(row.precio_venta_minorista || 0),
    priceWholesale: Number(row.precio_venta_mayorista || 0),
    unidad: row.unidad,
    stock: Number(row.stock || 0),
    minStock: Number(row.stock_minimo || 0),
    active: row.activo,
    // Se vendió sin que figurara en el stock y nadie lo ha contado desde entonces.
    porContar: row.por_contar != null ? { cantidad: Number(row.por_contar), desde: row.por_contar_desde } : null,
  };
}

export function validateProductoPayload(payload: Payload): void {
  const requiredFields: [string, string][] = [
    ['code', 'codigo de barras'],
    ['name', 'nombre'],
  ];

  for (const [field, label] of requiredFields) {
    if (!String(payload[field] || '').trim()) {
      throw createHttpError(400, `El campo ${label} es obligatorio`);
    }
  }

  if (!payload.categoryId && !String(payload.category || '').trim()) {
    throw createHttpError(400, 'La categoria es obligatoria');
  }

  if (payload.unidad && !UNIDADES.includes(payload.unidad)) {
    throw createHttpError(400, `La unidad debe ser una de estas: ${UNIDADES.join(', ')}`);
  }

  const numericFields = ['priceBuy', 'priceRetail', 'priceWholesale', 'stock', 'minStock'];

  for (const field of numericFields) {
    const value = Number(payload[field] || 0);
    if (!Number.isFinite(value)) {
      throw createHttpError(400, `El campo ${field} debe ser un número`);
    }
    if (value < 0) {
      throw createHttpError(400, `El campo ${field} no puede ser negativo`);
    }
  }
}

// Busca las categorías por nombre y crea las que falten.
export async function resolverCategorias(payloads: Payload[]): Promise<Map<string, string>> {
  const nombres = [...new Set(payloads.map((p) => String(p.category || '').trim()).filter(Boolean))];
  if (nombres.length === 0) return new Map();

  await consultar(
    'insert into categorias (nombre) select unnest($1::text[]) on conflict (nombre) do nothing',
    [nombres],
  );
  const filas = await consultar('select id, nombre from categorias where nombre = any($1::text[])', [nombres]);
  return new Map(filas.map((c) => [c.nombre, c.id]));
}

// Fila de la base a partir de un payload ya validado. El nombre de la categoría
// manda sobre el id: al editar, el formulario todavía trae el id anterior.
export function productoToDb(payload: Payload, categorias: Map<string, string>) {
  const unidad = payload.unidad || 'unidad';
  const redondear = unidad === 'unidad' ? Math.round : redondearCantidad;

  return {
    codigo_barra: String(payload.code).trim(),
    nombre: String(payload.name).trim(),
    descripcion: String(payload.description || '').trim() || null,
    categoria_id: categorias.get(String(payload.category || '').trim()) ?? payload.categoryId ?? null,
    proveedor_id: payload.proveedorId || null,
    precio_compra: Number(payload.priceBuy || 0),
    precio_venta_minorista: Number(payload.priceRetail || 0),
    precio_venta_mayorista: Number(payload.priceWholesale || 0),
    unidad,
    stock: redondear(Number(payload.stock || 0)),
    stock_minimo: redondear(Number(payload.minStock || 0)),
    activo: payload.active ?? true,
  };
}
