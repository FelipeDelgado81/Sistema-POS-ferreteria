import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { consultar, consultarUna } from '../lib/db';
import { asyncHandler, createHttpError } from '../lib/http';

const router = Router();

type Row = Record<string, any>;
type Payload = Record<string, any>;

const COLUMNAS = 'id, rut, razon_social, contacto, telefono, email, created_at';
const NO_ENCONTRADO = 'Proveedor no encontrado';

function mapProveedorFromDb(row: Row) {
  return {
    id: row.id,
    rut: row.rut || '',
    razonSocial: row.razon_social,
    contacto: row.contacto || '',
    telefono: row.telefono || '',
    email: row.email || '',
    createdAt: row.created_at,
  };
}

function validateProveedorPayload(payload: Payload): void {
  if (!String(payload.razonSocial || '').trim()) {
    throw createHttpError(400, 'La razón social es obligatoria');
  }
}

// Valores en el orden que usan el insert y el update.
function valoresProveedor(payload: Payload) {
  return [
    String(payload.razonSocial).trim(),
    ...['rut', 'contacto', 'telefono', 'email'].map((campo) => String(payload[campo] || '').trim() || null),
  ];
}

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const proveedores = await consultar(`select ${COLUMNAS} from proveedores order by razon_social, id`);
    res.status(200).json(proveedores.map(mapProveedorFromDb));
  }),
);

router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    validateProveedorPayload(req.body);

    const [proveedor] = await consultar(
      `insert into proveedores (razon_social, rut, contacto, telefono, email)
       values ($1, $2, $3, $4, $5)
       returning ${COLUMNAS}`,
      valoresProveedor(req.body),
    );

    res.status(201).json(mapProveedorFromDb(proveedor));
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const proveedor = await consultarUna(
      `select ${COLUMNAS} from proveedores where id = $1`,
      [req.params.id],
      NO_ENCONTRADO,
    );

    res.status(200).json(mapProveedorFromDb(proveedor));
  }),
);

router.put(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    validateProveedorPayload(req.body);

    const proveedor = await consultarUna(
      `update proveedores
       set razon_social = $1, rut = $2, contacto = $3, telefono = $4, email = $5
       where id = $6
       returning ${COLUMNAS}`,
      [...valoresProveedor(req.body), req.params.id],
      NO_ENCONTRADO,
    );

    res.status(200).json(mapProveedorFromDb(proveedor));
  }),
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    await consultarUna('delete from proveedores where id = $1 returning id', [req.params.id], NO_ENCONTRADO);
    res.status(200).json({ success: true });
  }),
);

export default router;
