import { daysUntilExpiry } from 'dte-sdk';
import { consultar } from '../db';
import { fechaChile, inicioDiaChile } from '../fechas';
import { foliosRestantes, leerCarpeta, leerUltimoFolio } from './carpeta';
import { mayorFolio, type Opciones } from './cola';

export interface NotaPendiente {
  id: string;
  folio: number;
  monto: number;
}

export interface Rechazada {
  id: string;
  folio: number;
  motivo: string;
}

export interface EstadoBoletas {
  activa: boolean;
  avisos: string[];
  rechazadas: Rechazada[];
  // Boletas de ventas anuladas o devueltas, que necesitan una nota de crédito.
  notas: NotaPendiente[];
}

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const FOLIOS_POCOS = 100;
const DIAS_CERTIFICADO = 30;
const DIAS_AVISO_RESPALDO = 7;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

async function avisosCarpeta({ carpeta, clave }: Opciones, ahora: Date): Promise<string[]> {
  const { config, certificado, folios } = leerCarpeta(carpeta, clave);
  const ultimo = leerUltimoFolio(carpeta, await mayorFolio());
  const avisos: string[] = [];

  const quedan = foliosRestantes(folios, ultimo.folio);
  if (quedan === 0) avisos.push('No quedan folios: las ventas esperan su boleta hasta cargar más.');
  else if (quedan < (config.avisoFolios ?? FOLIOS_POCOS)) {
    avisos.push(`${quedan === 1 ? 'Queda 1 folio' : `Quedan ${quedan} folios`} para boletas: pide más en el SII.`);
  }

  const dias = daysUntilExpiry(certificado, { now: ahora });
  if (dias <= DIAS_CERTIFICADO) avisos.push(`El certificado digital vence en ${plural(dias, 'día', 'días')}.`);

  const { restaurado } = ultimo;
  if (restaurado && ahora.getTime() - Date.parse(restaurado.visto) < DIAS_AVISO_RESPALDO * DIA) {
    avisos.push(
      `Se volvió a un respaldo antiguo: revisa en el SII las boletas emitidas después de la N° ${restaurado.base}, ` +
        `hasta la N° ${restaurado.folio}. Las ventas de ese período no se emiten solas.`,
    );
  }

  const inicioDia = new Date(inicioDiaChile(fechaChile(ahora)));
  const desde = new Date(config.desde);
  const [{ n }] = await consultar(
    `select count(*)::int as n from ventas
     where estado = 'completada' and medio_pago in ('fiado', 'mixto') and fecha >= $1`,
    [desde > inicioDia ? desde : inicioDia],
  );
  if (n > 0) {
    avisos.push(`Hoy hubo ${plural(n, 'venta fiada o con pago mixto', 'ventas fiadas o con pago mixto')}: su boleta no se emite sola.`);
  }
  return avisos;
}

async function avisosEnvio(ahora: Date): Promise<string[]> {
  const avisos: string[] = [];
  const [cuenta] = await consultar(
    `select count(*) filter (where b.estado = 'por_emitir' and b.ultimo_error is not null and v.estado = 'completada')::int as con_error,
            max(b.ultimo_error) filter (where b.estado = 'por_emitir' and v.estado = 'completada') as error,
            count(*) filter (where b.estado = 'pendiente' and b.emitida < $1)::int as sin_enviar,
            max(b.ultimo_error) filter (where b.estado = 'pendiente' and b.emitida < $1) as error_envio,
            count(*) filter (where b.estado = 'enviada' and b.enviada < $2)::int as sin_respuesta
     from boletas b join ventas v on v.id = b.venta_id
     where b.estado in ('por_emitir', 'pendiente', 'enviada')`,
    [new Date(ahora.getTime() - HORA), new Date(ahora.getTime() - DIA)],
  );
  if (cuenta.con_error) avisos.push(`Hay ${plural(cuenta.con_error, 'venta', 'ventas')} sin boleta: ${cuenta.error}.`);
  if (cuenta.sin_enviar) {
    avisos.push(`${plural(cuenta.sin_enviar, 'boleta lleva', 'boletas llevan')} más de una hora sin enviarse al SII: ${cuenta.error_envio ?? 'están en la fila'}.`);
  }
  if (cuenta.sin_respuesta) {
    avisos.push(`${plural(cuenta.sin_respuesta, 'boleta lleva', 'boletas llevan')} más de un día sin respuesta del SII.`);
  }
  return avisos;
}

// Lo que falta cubrir con nota de crédito en cada boleta emitida.
const NOTAS = `
  select * from (
    select b.id, b.folio, (case v.estado when 'anulada' then v.total else v.devuelto end - b.nota_credito)::float as monto
    from boletas b join ventas v on v.id = b.venta_id
    where b.estado in ('pendiente', 'enviada', 'aceptada')
  ) n
  where monto > 0`;

export async function avisosBoleta({ ahora = new Date(), ...opciones }: Opciones): Promise<EstadoBoletas> {
  const deCarpeta = await avisosCarpeta(opciones, ahora).catch((err: Error) => [`No se pueden emitir boletas: ${err.message}.`]);
  return {
    activa: true,
    avisos: ['Ensayo de boletas: no son válidas ni se envían al SII.', ...deCarpeta, ...(await avisosEnvio(ahora))],
    rechazadas: await consultar<Rechazada>(
      `select b.id, b.folio, b.ultimo_error as motivo from boletas b join ventas v on v.id = b.venta_id
       where b.estado = 'rechazada' and v.estado = 'completada' order by b.folio`,
    ),
    notas: await consultar<NotaPendiente>(`${NOTAS} order by folio`),
  };
}

// `monto` es el que se vio en pantalla: si cambió mientras tanto, no se marca nada.
export async function marcarNotaCredito(id: string, monto: number): Promise<boolean> {
  const marcadas = await consultar(
    `update boletas b set nota_credito = nota_credito + n.monto::numeric
     from (${NOTAS}) n where n.id = b.id and b.id = $1 and n.monto = $2 returning b.id`,
    [id, monto],
  );
  return marcadas.length > 0;
}
