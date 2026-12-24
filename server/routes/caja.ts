import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { consultar, consultarUna, enTransaccion } from '../lib/db';
import { fechaChile } from '../lib/fechas';
import { asyncHandler, createHttpError } from '../lib/http';
import { exigirMontoRazonable, leerTexto } from '../lib/limites';

const router = Router();

type Row = Record<string, any>;
type Payload = Record<string, any>;

// `fecha` va como texto: es un día del calendario, sin hora ni zona horaria.
const COLUMNAS = `
  id, fecha::text, estado, fondo_inicial, efectivo_fisico, diferencia, created_at, closed_at, abierta_por, cerrada_por
`;

const MAX_CIERRES = 90;

// Lo que se cobró por cada medio. Un pago mixto se separa en sus dos partes.
function partesDeVenta(v: Row) {
  const total = Number(v.total);
  if (v.medio_pago === 'transferencia') return [{ tipo: 'venta_transferencia' as const, monto: total }];
  if (v.medio_pago === 'fiado') return [{ tipo: 'venta_fiado' as const, monto: total }];
  const efectivo = { tipo: 'venta_efectivo' as const, monto: Number(v.pago_efectivo) };
  const tarjeta = { tipo: 'venta_tarjeta' as const, monto: Number(v.pago_tarjeta) };
  if (v.medio_pago === 'mixto') return [efectivo, tarjeta];
  return [v.medio_pago === 'tarjeta' ? tarjeta : efectivo];
}

const DEVUELTO_A: Record<string, string> = {
  tarjeta: 'a la tarjeta',
  transferencia: 'por transferencia',
  fiado: 'descontada de la deuda',
};

async function buildCajaActual(cajaRow: Row | null) {
  if (!cajaRow) return null;

  // Una caja cerrada no suma lo que se venda después del cierre, ni cambia si más
  // tarde se anula una venta. Se mira también el día, porque una caja olvidada
  // se cierra cuando ya pueden haber ventas de otro.
  const ventas = await consultar(
    `select v.id, v.fecha, v.total, v.medio_pago, v.pago_efectivo, v.pago_tarjeta, v.usuario_nombre
     from ventas v
     join caja_diaria c on c.id = $1
     where (
         v.estado = 'completada'
         or exists (select 1 from devoluciones d where d.venta_id = v.id and d.fecha > c.closed_at)
       )
       and v.fecha >= c.created_at
       and (v.fecha at time zone 'America/Santiago')::date = c.fecha
       and (c.closed_at is null or v.fecha <= c.closed_at)
     order by v.fecha, v.id`,
    [cajaRow.id],
  );

  const movimientos = await consultar(
    'select * from movimientos_caja where caja_id = $1 order by created_at, id',
    [cajaRow.id],
  );

  // Lo que se devolvió a la tarjeta, por transferencia o de una deuda. El efectivo ya
  // está en los movimientos, como retiro.
  const devoluciones = await consultar(
    `select d.fecha, d.venta_id, d.usuario_nombre, d.medio_otro, d.monto_otro, d.monto_deuda
     from devoluciones d
     join caja_diaria c on c.id = $1
     where (d.monto_otro > 0 or d.monto_deuda > 0)
       and d.fecha >= c.created_at
       and (d.fecha at time zone 'America/Santiago')::date = c.fecha
       and (c.closed_at is null or d.fecha <= c.closed_at)
     order by d.fecha, d.id`,
    [cajaRow.id],
  );
  const devuelto = devoluciones.flatMap((d) =>
    [
      { medio: d.medio_otro as string, monto: Number(d.monto_otro), devolucion: d },
      { medio: 'fiado', monto: Number(d.monto_deuda), devolucion: d },
    ].filter((parte) => parte.monto > 0),
  );
  const sumarDevuelto = (medio: string) =>
    devuelto.reduce((suma, d) => (d.medio === medio ? suma + d.monto : suma), 0);

  // Lo que se abonó a deudas sin efectivo, un pago por línea aunque cubra varias, para
  // calzarlo con el banco. El efectivo ya está en los movimientos, como ingreso.
  const abonos = await consultar(
    `select min(a.fecha) as fecha, a.medio_pago, sum(a.monto) as monto, min(a.usuario) as usuario,
            min(cl.razon_social) as cliente
     from abonos_fiados a
     join fiados f on f.id = a.fiado_id
     join clientes cl on cl.id = f.cliente_id
     join caja_diaria c on c.id = $1
     where a.medio_pago <> 'efectivo'
       and a.fecha >= c.created_at
       and (a.fecha at time zone 'America/Santiago')::date = c.fecha
       and (c.closed_at is null or a.registrado_at <= c.closed_at)
       and (a.anulado_at is null or a.anulado_at > c.closed_at)
     group by a.pago_id, a.medio_pago
     order by 1, a.pago_id`,
    [cajaRow.id],
  );
  const sumarAbonos = (medio: string) =>
    abonos.reduce((suma, a) => (a.medio_pago === medio ? suma + Number(a.monto) : suma), 0);

  const cobros = ventas.flatMap((v) => partesDeVenta(v).map((parte) => ({ ...parte, venta: v })));
  const sumar = (tipo: (typeof cobros)[number]['tipo']) =>
    cobros.reduce((suma, c) => (c.tipo === tipo ? suma + c.monto : suma), 0);
  const ventasEfectivo = sumar('venta_efectivo');
  const ventasTarjeta = sumar('venta_tarjeta') - sumarDevuelto('tarjeta');
  const ventasTransferencia = sumar('venta_transferencia') - sumarDevuelto('transferencia');
  const ventasFiado = sumar('venta_fiado') - sumarDevuelto('fiado');

  let ingresos = 0;
  let retiros = 0;
  for (const m of movimientos) {
    if (m.tipo === 'retiro') retiros += Number(m.monto);
    else ingresos += Number(m.monto);
  }

  const fondoInicial = Number(cajaRow.fondo_inicial);
  const efectivoEsperado = fondoInicial + ventasEfectivo + ingresos - retiros;

  const lineas = [
    {
      hora: cajaRow.created_at as Date,
      tipo: 'apertura' as const,
      descripcion: 'Fondo Fijo Inicial',
      monto: fondoInicial,
      usuario: cajaRow.abierta_por || '',
    },
    ...cobros.map(({ tipo, monto, venta }) => ({
      hora: venta.fecha as Date,
      tipo,
      descripcion: `Venta #${String(venta.id).slice(0, 8)}${venta.medio_pago === 'mixto' ? ' (pago mixto)' : ''}`,
      monto,
      usuario: venta.usuario_nombre || '',
    })),
    ...devuelto.map(({ medio, monto, devolucion }) => ({
      hora: devolucion.fecha as Date,
      tipo: 'devolucion' as const,
      descripcion: `Devolución de la venta #${String(devolucion.venta_id).slice(0, 8)}, ${DEVUELTO_A[medio]}`,
      monto,
      usuario: devolucion.usuario_nombre || '',
    })),
    ...abonos.map((a) => ({
      hora: a.fecha as Date,
      tipo: `abono_${a.medio_pago}` as 'abono_tarjeta' | 'abono_transferencia',
      descripcion: `Abono fiado - ${a.cliente}`,
      monto: Number(a.monto),
      usuario: a.usuario || '',
    })),
    ...movimientos.map((m) => ({
      hora: m.created_at as Date,
      tipo: m.tipo as 'ingreso' | 'retiro',
      descripcion: m.descripcion || (m.tipo === 'retiro' ? 'Retiro de efectivo' : 'Ingreso de efectivo'),
      monto: Number(m.monto),
      usuario: m.usuario || '',
    })),
  ].sort((a, b) => a.hora.getTime() - b.hora.getTime());

  return {
    id: cajaRow.id,
    fecha: cajaRow.fecha,
    estado: cajaRow.estado,
    fondoInicial,
    ventasEfectivo,
    ventasTarjeta,
    ventasTransferencia,
    ventasFiado,
    abonosTarjeta: sumarAbonos('tarjeta'),
    abonosTransferencia: sumarAbonos('transferencia'),
    ingresos,
    retiros,
    efectivoEsperado,
    efectivoFisico: cajaRow.efectivo_fisico != null ? Number(cajaRow.efectivo_fisico) : null,
    diferencia: cajaRow.diferencia != null ? Number(cajaRow.diferencia) : null,
    abiertaAt: cajaRow.created_at,
    cerradaAt: cajaRow.closed_at,
    cerradaPor: cajaRow.cerrada_por,
    lineas,
  };
}

async function fetchCajaHoy(): Promise<Row | null> {
  const rows = await consultar(`select ${COLUMNAS} from caja_diaria where fecha = $1`, [fechaChile()]);
  return rows[0] ?? null;
}

// La caja más antigua de otro día que nadie cerró.
async function fetchCajaPendiente(): Promise<Row | null> {
  const rows = await consultar(
    `select ${COLUMNAS} from caja_diaria where estado = 'abierta' and fecha < $1 order by caja_diaria.fecha limit 1`,
    [fechaChile()],
  );
  return rows[0] ?? null;
}

const buscarCaja = (id: unknown) =>
  consultarUna(`select ${COLUMNAS} from caja_diaria where id = $1`, [id], 'Caja no encontrada');

// Hasta que termine la transacción, nadie más vende con esta caja, la mueve ni la cierra.
async function bloquearCaja(id: string | undefined): Promise<Row | null> {
  const [caja] = await consultar(`select ${COLUMNAS} from caja_diaria where id = $1 for update`, [id ?? null]);
  return caja ?? null;
}

function exigirAbierta(caja: Row | null): Row {
  if (!caja) throw createHttpError(409, 'No hay una caja abierta hoy');
  if (caja.estado !== 'abierta') throw createHttpError(409, 'La caja ya fue cerrada');
  return caja;
}

router.use(requireAuth);

router.get(
  '/actual',
  asyncHandler(async (_req, res) => {
    const caja = await fetchCajaHoy();
    res.status(200).json(await buildCajaActual(caja));
  }),
);

router.get(
  '/pendiente',
  asyncHandler(async (_req, res) => {
    res.status(200).json(await buildCajaActual(await fetchCajaPendiente()));
  }),
);

router.get(
  '/historial',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const cajas = await consultar(
      `select id, fecha::text, ventas_efectivo, ventas_tarjeta, ventas_transferencia,
              efectivo_esperado, efectivo_fisico, diferencia
       from caja_diaria
       where estado = 'cerrada'
       order by caja_diaria.fecha desc
       limit $1`,
      [MAX_CIERRES],
    );
    res.status(200).json(
      cajas.map((c) => ({
        id: c.id,
        fecha: c.fecha,
        ventasEfectivo: Number(c.ventas_efectivo),
        ventasTarjeta: Number(c.ventas_tarjeta),
        ventasTransferencia: Number(c.ventas_transferencia),
        efectivoEsperado: Number(c.efectivo_esperado),
        efectivoFisico: Number(c.efectivo_fisico),
        diferencia: Number(c.diferencia),
      })),
    );
  }),
);

router.get(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    res.status(200).json(await buildCajaActual(await buscarCaja(req.params.id)));
  }),
);

router.post(
  '/abrir',
  asyncHandler(async (req, res) => {
    const payload: Payload = req.body;
    const fondoInicial = Number(payload.fondoInicial);

    if (!Number.isFinite(fondoInicial) || fondoInicial < 0) {
      throw createHttpError(400, 'El fondo inicial debe ser un monto válido');
    }
    exigirMontoRazonable(fondoInicial);

    const existente = await fetchCajaHoy();
    if (existente) {
      throw createHttpError(409, 'La caja de hoy ya fue abierta');
    }

    const pendiente = await fetchCajaPendiente();
    if (pendiente) {
      const dia = pendiente.fecha.split('-').reverse().join('-');
      throw createHttpError(409, `Primero cierra la caja del ${dia}, que quedó abierta`);
    }

    const [caja] = await consultar(
      `insert into caja_diaria (fondo_inicial, abierta_por) values ($1, $2) returning ${COLUMNAS}`,
      [fondoInicial, req.user?.name],
    );

    res.status(201).json(await buildCajaActual(caja));
  }),
);

router.post(
  '/movimiento',
  asyncHandler(async (req, res) => {
    const payload: Payload = req.body;
    const monto = Number(payload.monto);

    if (!['ingreso', 'retiro'].includes(payload.tipo)) {
      throw createHttpError(400, 'El tipo debe ser ingreso o retiro');
    }
    if (!Number.isFinite(monto) || monto <= 0) {
      throw createHttpError(400, 'El monto debe ser mayor a cero');
    }
    exigirMontoRazonable(monto);
    const descripcion = leerTexto(payload.descripcion);

    const caja = await enTransaccion(async () => {
      const abierta = exigirAbierta(await bloquearCaja((await fetchCajaHoy())?.id));
      await consultar(
        'insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario) values ($1, $2, $3, $4, $5)',
        [abierta.id, payload.tipo, monto, descripcion, req.user?.name],
      );
      return abierta;
    });

    res.status(201).json(await buildCajaActual(caja));
  }),
);

router.post(
  '/cerrar',
  asyncHandler(async (req, res) => {
    const payload: Payload = req.body;
    const efectivoFisico = Number(payload.efectivoFisico);

    if (!Number.isFinite(efectivoFisico) || efectivoFisico < 0) {
      throw createHttpError(400, 'El efectivo físico debe ser un monto válido');
    }

    exigirMontoRazonable(efectivoFisico);

    const actualizada = await enTransaccion(async () => {
      // Con `cajaId` se cierra una de otro día que quedó abierta.
      const { id } = (payload.cajaId ? await buscarCaja(payload.cajaId) : await fetchCajaHoy()) ?? {};
      const cajaRow = exigirAbierta(await bloquearCaja(id));

      const estado = (await buildCajaActual(cajaRow))!;
      const [cerrada] = await consultar(
        // `clock_timestamp` y no `now`, que es la hora en que partió la transacción: una venta
        // que terminó mientras esta esperaba quedaría después del cierre.
        `update caja_diaria
         set estado = 'cerrada', ventas_efectivo = $2, ventas_tarjeta = $3, ingresos = $4, retiros = $5,
             efectivo_esperado = $6, efectivo_fisico = $7, diferencia = $8, ventas_transferencia = $9,
             closed_at = clock_timestamp(), cerrada_por = $10
         where id = $1
         returning ${COLUMNAS}`,
        [
          cajaRow.id,
          estado.ventasEfectivo,
          estado.ventasTarjeta,
          estado.ingresos,
          estado.retiros,
          estado.efectivoEsperado,
          efectivoFisico,
          efectivoFisico - estado.efectivoEsperado,
          estado.ventasTransferencia,
          req.user?.name,
        ],
      );
      return cerrada;
    });

    res.status(200).json(await buildCajaActual(actualizada));
  }),
);

// Para corregir un cierre hecho por error: sin caja abierta no se puede vender.
router.post(
  '/reabrir',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const caja = await fetchCajaHoy();
    if (caja?.estado !== 'cerrada') {
      throw createHttpError(409, 'No hay una caja cerrada hoy');
    }

    const [actualizada] = await consultar(
      `update caja_diaria
       set estado = 'abierta', efectivo_fisico = null, diferencia = null, closed_at = null, cerrada_por = null
       where id = $1
       returning ${COLUMNAS}`,
      [caja.id],
    );

    res.status(200).json(await buildCajaActual(actualizada));
  }),
);

export default router;
