import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { consultar, consultarUna } from '../lib/db';
import { asyncHandler, createHttpError } from '../lib/http';
import { leerTexto } from '../lib/limites';

const router = Router();

type Row = Record<string, any>;
type Payload = Record<string, any>;

const NO_ENCONTRADO = 'Cliente no encontrado';

// `origen` es la tabla o el nombre de un `with` que devuelve filas de clientes.
const selectClientes = (origen = 'clientes') => `
  select
    c.*,
    (select coalesce(sum(f.saldo_pendiente), 0) from fiados f where f.cliente_id = c.id and f.estado = 'pendiente') as deuda
  from ${origen} c
`;

function mapClienteFromDb(row: Row) {
  return {
    id: row.id,
    razonSocial: row.razon_social,
    rut: row.rut || '',
    direccion: row.direccion || '',
    email: row.email || '',
    telefono: row.telefono || '',
    tipo: row.tipo === 'empresa' ? 'Empresa' : 'Persona',
    deuda: Number(row.deuda),
    createdAt: row.created_at,
  };
}

function validateClientePayload(payload: Payload): void {
  if (!String(payload.razonSocial || '').trim()) {
    throw createHttpError(400, 'La razón social es obligatoria');
  }
}

// Valores en el orden que usan el insert y el update.
function valoresCliente(payload: Payload) {
  return [
    ...['razonSocial', 'rut', 'direccion', 'email', 'telefono'].map((campo) => leerTexto(payload[campo], 200)),
    String(payload.tipo || 'persona').toLowerCase(),
  ];
}

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const clientes = await consultar(`${selectClientes()} order by c.razon_social, c.id`);
    res.status(200).json(clientes.map(mapClienteFromDb));
  }),
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const payload = req.body;
    if (!['persona', 'empresa'].includes(String(payload.tipo || '').toLowerCase())) {
      throw createHttpError(400, 'El tipo debe ser persona o empresa');
    }
    validateClientePayload(payload);

    const [cliente] = await consultar(
      `with nuevo as (
         insert into clientes (razon_social, rut, direccion, email, telefono, tipo)
         values ($1, $2, $3, $4, $5, $6)
         returning *
       ) ${selectClientes('nuevo')}`,
      valoresCliente(payload),
    );

    res.status(201).json(mapClienteFromDb(cliente));
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const cliente = await consultarUna(`${selectClientes()} where c.id = $1`, [req.params.id], NO_ENCONTRADO);
    res.status(200).json(mapClienteFromDb(cliente));
  }),
);

// Un vendedor crea clientes, pero no les cambia el nombre ni el RUT: ahí está anotada su deuda.
router.put(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    validateClientePayload(req.body);

    const cliente = await consultarUna(
      `with editado as (
         update clientes
         set razon_social = $1, rut = $2, direccion = $3, email = $4, telefono = $5, tipo = $6
         where id = $7
         returning *
       ) ${selectClientes('editado')}`,
      [...valoresCliente(req.body), req.params.id],
      NO_ENCONTRADO,
    );

    res.status(200).json(mapClienteFromDb(cliente));
  }),
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    await consultarUna('delete from clientes where id = $1 returning id', [req.params.id], NO_ENCONTRADO);
    res.status(200).json({ success: true });
  }),
);

export default router;
