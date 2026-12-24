import { consultar } from '../db';
import { anotarUltimoFolio, leerCarpeta, leerUltimoFolio, siguienteFolio, type Emision, type UltimoFolio } from './carpeta';
import { crearBoleta } from './documento';

// Lo que habla con el SII: el de ensayo (ensayo.ts) o la conexión directa (sii.ts).
export interface Sii {
  // Devuelve el número de envío.
  enviar(xml: string): Promise<string>;
  consultar(trackId: string): Promise<{ estado: 'procesando' | 'aceptada' | 'rechazada'; detalle?: string }>;
  // Si el SII ya tiene la boleta de este archivo, o tiene otra con su mismo número.
  buscar(xml: string): Promise<'recibida' | 'distinta' | 'no'>;
}

export interface Opciones {
  carpeta: string;
  clave: string;
  ahora?: Date;
}

const MINUTO = 60_000;
const ESPERA_MAXIMA = 5;

const masTarde = (ahora: Date, minutos: number) => new Date(ahora.getTime() + minutos * MINUTO);
const espera = (intentos: number) => Math.min(2 ** intentos, ESPERA_MAXIMA);

// Los medios de pago que llevan boleta. Los fiados y pagos mixtos quedan fuera hasta que el
// contador diga qué documento corresponde.
const mediosConBoleta = (conTarjeta = false) => ['efectivo', 'transferencia', ...(conTarjeta ? ['tarjeta'] : [])];

export async function mayorFolio(): Promise<number> {
  const [{ folio }] = await consultar<{ folio: number }>('select coalesce(max(folio), 0)::int as folio from boletas');
  return folio;
}

// Concilia lo que sabe la base con lo anotado en la carpeta.
async function ultimoFolio(carpeta: string, ahora: Date): Promise<UltimoFolio> {
  const enBase = await mayorFolio();
  const anotado = leerUltimoFolio(carpeta, enBase);
  if (enBase > anotado.folio) {
    const ultimo = { ...anotado, folio: enBase, fecha: ahora.toISOString() };
    anotarUltimoFolio(carpeta, ultimo);
    return ultimo;
  }
  if (enBase < anotado.folio && anotado.restaurado?.folio !== anotado.folio) {
    const ultimo = {
      ...anotado,
      restaurado: { base: enBase, folio: anotado.folio, corte: anotado.fecha, visto: ahora.toISOString() },
    };
    anotarUltimoFolio(carpeta, ultimo);
    return ultimo;
  }
  return anotado;
}

async function anotarVentas({ config }: Emision, corte: string | undefined, ahora: Date): Promise<void> {
  await consultar(
    `insert into boletas (venta_id, proximo_intento)
     select v.id, $4
     from ventas v
     where v.estado = 'completada' and v.total > 0 and v.medio_pago = any($1)
       and v.fecha >= $2 and ($3::timestamptz is null or v.fecha > $3)
       and not exists (select 1 from boletas b where b.venta_id = v.id)
     order by v.fecha
     on conflict do nothing`,
    [mediosConBoleta(config.conTarjeta), new Date(config.desde), corte ?? null, ahora],
  );
}

async function leerVenta(ventaId: string) {
  const [venta] = await consultar(
    `select v.fecha, v.medio_pago, v.descuento_monto, v.total, c.razon_social, c.rut
     from ventas v left join clientes c on c.id = v.cliente_id where v.id = $1`,
    [ventaId],
  );
  const items = await consultar(
    `select p.nombre, p.unidad, d.cantidad, d.precio_unitario
     from detalle_ventas d join productos p on p.id = d.producto_id where d.venta_id = $1 order by p.nombre, d.id`,
    [ventaId],
  );
  return {
    fecha: new Date(venta.fecha),
    medioPago: venta.medio_pago,
    descuento: Number(venta.descuento_monto),
    total: Number(venta.total),
    cliente: venta.razon_social ? { nombre: venta.razon_social, rut: venta.rut } : null,
    items: items.map((d) => ({
      nombre: d.nombre, unidad: d.unidad, cantidad: Number(d.cantidad), precio: Number(d.precio_unitario),
    })),
  };
}

async function emitir(carpeta: string, emision: Emision, inicial: UltimoFolio, ahora: Date): Promise<void> {
  let ultimo = inicial;
  const porEmitir = await consultar(
    `select b.id, b.venta_id from boletas b join ventas v on v.id = b.venta_id
     where b.estado = 'por_emitir' and b.proximo_intento <= $1 and v.estado = 'completada'
       and ($2::timestamptz is null or v.fecha > $2)
     order by v.fecha, b.id`,
    [ahora, ultimo.restaurado?.corte ?? null],
  );
  for (const { id, venta_id: ventaId } of porEmitir) {
    const siguiente = siguienteFolio(emision.folios, ultimo.folio);
    if (!siguiente) return;

    let xml: string;
    try {
      xml = crearBoleta({ venta: await leerVenta(ventaId), ...siguiente, ...emision, ahora });
    } catch (err) {
      await consultar('update boletas set ultimo_error = $2, proximo_intento = $3 where id = $1', [
        id, (err as Error).message, masTarde(ahora, ESPERA_MAXIMA),
      ]);
      continue;
    }
    await consultar(
      `update boletas set folio = $2, xml = $3, estado = 'pendiente', emitida = $4, proximo_intento = $4, ultimo_error = null
       where id = $1`,
      [id, siguiente.folio, xml, ahora],
    );
    ultimo = { ...ultimo, folio: siguiente.folio, fecha: ahora.toISOString() };
    anotarUltimoFolio(carpeta, ultimo);
  }
}

// Atiende las que ya les toca. Al primer error se detiene: si no hay internet, las demás
// también fallarían, y la que falló queda para después de las otras.
async function atender(estado: string, ahora: Date, accion: (boleta: Record<string, any>) => Promise<void>): Promise<void> {
  const boletas = await consultar(
    'select id, xml, track_id, intentos from boletas where estado = $1 and proximo_intento <= $2 order by proximo_intento, folio',
    [estado, ahora],
  );
  for (const boleta of boletas) {
    try {
      await accion(boleta);
    } catch (err) {
      await consultar(
        'update boletas set intentos = intentos + 1, ultimo_error = $2, proximo_intento = $3 where id = $1',
        [boleta.id, (err as Error).message, masTarde(ahora, espera(boleta.intentos))],
      );
      return;
    }
  }
}

const OTRA_BOLETA = 'El SII ya tiene otra boleta con este número';

const resolver = (id: string, estado: 'aceptada' | 'rechazada', motivo: string | null = null) =>
  consultar('update boletas set estado = $2, ultimo_error = $3 where id = $1', [id, estado, motivo]);

// Solo la pide el administrador. La vuelta siguiente confirma que el SII no la tenga y emite otra.
export async function emitirDeNuevo(id: string): Promise<boolean> {
  const pedidas = await consultar(
    `update boletas set estado = 'por_reemplazar', intentos = 0, proximo_intento = '-infinity'
     where id = $1 and estado = 'rechazada' returning id`,
    [id],
  );
  return pedidas.length > 0;
}

// Una vuelta completa: anota las ventas nuevas, emite sus boletas, las envía y pregunta por
// las enviadas. Emitir no necesita internet.
export async function procesarBoletas(
  { carpeta, clave, conectar, ahora = new Date() }: Opciones & { conectar: (emision: Emision) => Sii },
): Promise<void> {
  const emision = leerCarpeta(carpeta, clave);
  const sii = conectar(emision);
  const ultimo = await ultimoFolio(carpeta, ahora);
  await anotarVentas(emision, ultimo.restaurado?.corte, ahora);
  await atender('por_reemplazar', ahora, async ({ id, xml }) => {
    if ((await sii.buscar(xml)) === 'recibida') {
      await resolver(id, 'aceptada');
      return;
    }
    await consultar(
      `with anterior as (update boletas set estado = 'reemplazada' where id = $1 returning venta_id)
       insert into boletas (venta_id, proximo_intento) select venta_id, $2 from anterior`,
      [id, ahora],
    );
  });
  await emitir(carpeta, emision, ultimo, ahora);

  await atender('enviada', ahora, async ({ id, xml, track_id: trackId, intentos }) => {
    const { estado, detalle } = await sii.consultar(trackId);
    if (estado === 'procesando') {
      await consultar('update boletas set intentos = intentos + 1, proximo_intento = $2 where id = $1', [
        id, masTarde(ahora, espera(intentos)),
      ]);
    } else if (estado === 'aceptada' || (await sii.buscar(xml)) === 'recibida') {
      // Un envío repetido se rechaza aunque la boleta haya llegado bien la primera vez.
      await resolver(id, 'aceptada');
    } else {
      await resolver(id, 'rechazada', detalle ?? 'Sin motivo');
    }
  });
  await atender('pendiente', ahora, async ({ id, xml, intentos }) => {
    // Un intento que falló pudo haber llegado igual: primero se pregunta.
    const previa = intentos > 0 ? await sii.buscar(xml) : 'no';
    if (previa !== 'no') {
      await (previa === 'recibida' ? resolver(id, 'aceptada') : resolver(id, 'rechazada', OTRA_BOLETA));
      return;
    }
    const trackId = await sii.enviar(xml);
    await consultar(
      `update boletas set estado = 'enviada', track_id = $2, enviada = $3, intentos = 0, ultimo_error = null, proximo_intento = $4
       where id = $1`,
      [id, trackId, ahora, masTarde(ahora, 1)],
    );
  });
}
