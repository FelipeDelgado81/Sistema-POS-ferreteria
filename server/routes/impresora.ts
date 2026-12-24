import { Router } from 'express';
import { requireAdmin, requireAuth } from '../lib/auth';
import { consultar } from '../lib/db';
import { asyncHandler, createHttpError } from '../lib/http';
import { ABRIR_CAJON, aEscPos } from '../lib/impresora/escpos';
import { crearTicket, type FormatoTicket, type Linea, type VentaTicket } from '../lib/impresora/ticket';
import { enviar, listarImpresoras } from '../lib/impresora/windows';
import { buscarVenta } from './ventas';

const router = Router();

interface Impresora extends FormatoTicket {
  nombre: string | null;
  alVender: boolean;
  cajon: boolean;
  sinTildes: boolean;
}

async function leerImpresora(): Promise<Impresora> {
  const [fila] = await consultar('select * from impresora');
  return {
    nombre: fila.nombre,
    ancho: fila.ancho,
    alVender: fila.al_vender,
    cajon: fila.cajon,
    sinTildes: fila.sin_tildes,
    encabezado: fila.encabezado,
    pie: fila.pie,
  };
}

function leerFormulario(body: any): Impresora {
  const texto = (valor: unknown) => String(valor ?? '').replace(/\r\n/g, '\n').trim();
  const encabezado = texto(body?.encabezado);
  const pie = texto(body?.pie);
  if (![32, 48].includes(body?.ancho)) throw createHttpError(400, 'Elige el ancho del papel: 80 o 58 mm');
  if (!encabezado) throw createHttpError(400, 'Escribe el nombre de la ferretería');
  if (encabezado.length > 500 || pie.length > 500) throw createHttpError(400, 'El texto del ticket es muy largo');
  if (![body.alVender, body.cajon, body.sinTildes].every((valor) => typeof valor === 'boolean')) {
    throw createHttpError(400, 'Las opciones de la impresora no son válidas');
  }
  return {
    nombre: texto(body.nombre) || null,
    ancho: body.ancho,
    alVender: body.alVender,
    cajon: body.cajon,
    sinTildes: body.sinTildes,
    encabezado,
    pie,
  };
}

function exigirNombre({ nombre }: Impresora): string {
  if (!nombre) throw createHttpError(409, 'Falta elegir la impresora. Un administrador lo hace en la pantalla Impresora');
  return nombre;
}

const EJEMPLO: Omit<VentaTicket, 'fecha'> = {
  id: '00000000',
  estado: 'completada',
  vendedorNombre: null,
  clienteNombre: null,
  medioPago: 'efectivo',
  subtotal: 18740,
  descuentoMonto: 740,
  total: 18000,
  devuelto: 0,
  redondeo: 0,
  pagoEfectivo: 18000,
  pagoTarjeta: 0,
  montoRecibido: 20000,
  vuelto: 2000,
  items: [
    { productoNombre: 'Martillo carpintero ñandú', unidad: 'unidad', cantidad: 1, precioUnitario: 8990, total: 8990 },
    { productoNombre: 'Cable eléctrico 2,5 mm', unidad: 'metro', cantidad: 12.5, precioUnitario: 780, total: 9750 },
  ],
};
const ticketDeEjemplo = (impresora: Impresora): Linea[] => crearTicket({ ...EJEMPLO, fecha: new Date() }, impresora);

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.status(200).json(await leerImpresora());
  }),
);

router.put(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const i = leerFormulario(req.body);
    await consultar(
      `update impresora set nombre = $1, ancho = $2, al_vender = $3, cajon = $4, sin_tildes = $5, encabezado = $6, pie = $7`,
      [i.nombre, i.ancho, i.alVender, i.cajon, i.sinTildes, i.encabezado, i.pie],
    );
    res.status(200).json(await leerImpresora());
  }),
);

router.get(
  '/disponibles',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    res.status(200).json(await listarImpresoras());
  }),
);

router.post(
  '/vista-previa',
  requireAdmin,
  asyncHandler(async (req, res) => {
    res.status(200).json(ticketDeEjemplo(leerFormulario(req.body)));
  }),
);

router.post(
  '/prueba',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const impresora = await leerImpresora();
    const lineas: Linea[] = [
      { texto: 'PRUEBA', centro: true, negrita: true, grande: true },
      ...ticketDeEjemplo(impresora),
    ];
    await enviar(
      exigirNombre(impresora),
      Buffer.concat([impresora.cajon ? ABRIR_CAJON : Buffer.alloc(0), aEscPos(lineas, impresora)]),
    );
    res.status(200).json({ ok: true });
  }),
);

router.post(
  '/cajon',
  asyncHandler(async (req, res) => {
    const impresora = await leerImpresora();
    const nombre = exigirNombre(impresora);
    if (!impresora.cajon) throw createHttpError(409, 'El cajón está desactivado en la pantalla Impresora');
    await enviar(nombre, ABRIR_CAJON);
    console.log(`${new Date().toISOString()} ${req.user?.name} abrió el cajón sin una venta`);
    res.status(200).json({ ok: true });
  }),
);

// Alcanza para reintentar si la impresora no respondió. Después, el cajón se abre desde Caja, que
// anota quién fue.
const CAJON_MS = 10 * 60 * 1000;

// Al terminar una venta, o después con `copia`. Va aparte de la venta: si la impresora falla,
// la venta ya quedó guardada.
router.post(
  '/ventas/:id',
  asyncHandler(async (req, res) => {
    const copia = req.body?.copia === true;
    const impresora = await leerImpresora();
    if (!copia && !impresora.nombre) {
      res.status(200).json({ ok: true });
      return;
    }
    const nombre = exigirNombre(impresora);
    const venta = await buscarVenta(req.params.id);
    const reciente = Date.now() - new Date(venta.fecha).getTime() < CAJON_MS;
    const partes = [
      // Primero el cajón, para no esperar el papel antes de dar el vuelto.
      ...(!copia && reciente && impresora.cajon && venta.pagoEfectivo > 0 ? [ABRIR_CAJON] : []),
      ...(copia || impresora.alVender ? [aEscPos(crearTicket(venta, impresora, { copia }), impresora)] : []),
    ];
    if (partes.length > 0) await enviar(nombre, Buffer.concat(partes));
    res.status(200).json({ ok: true });
  }),
);

export default router;
