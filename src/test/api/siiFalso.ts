// Un SII de mentira en este mismo computador, con las direcciones y respuestas de la API de
// boletas. Revisa de verdad lo que recibe: firma, timbre, carátula y folios repetidos.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { verifyTransmittedEnvelope } from 'dte-sdk';

const dato = (xml: string, etiqueta: string) => new RegExp(`<${etiqueta}>([^<]*)<`).exec(xml)?.[1] ?? '';
const respuesta = (estado: string, cuerpo: string) =>
  `<?xml version="1.0"?><SII:RESPUESTA xmlns:SII="http://www.sii.cl/XMLSchema"><SII:RESP_HDR><ESTADO>${estado}</ESTADO></SII:RESP_HDR>` +
  `<SII:RESP_BODY>${cuerpo}</SII:RESP_BODY></SII:RESPUESTA>`;

export type Falla = 'cortar al recibir' | 'error 500' | 'texto raro' | 'rechazar' | 'token vencido';

export async function crearSiiFalso() {
  const boletas = new Map<string, { fecha: string; monto: string }>();
  const envios = new Map<string, { estado: string; detalle?: string }>();
  const recibidos: string[] = [];
  let falla: Falla | null = null;
  let tokens = 0;
  let token = '';

  const recibir = (xml: string): string => {
    const id = String(1000 + envios.size);
    const clave = `${dato(xml, 'RUTEmisor')}-39-${dato(xml, 'Folio')}`;
    if (falla === 'rechazar' || !verifyTransmittedEnvelope(xml).valid) {
      envios.set(id, { estado: 'EPR', detalle: 'Firma del documento inválida' });
    } else if (boletas.has(clave)) {
      envios.set(id, { estado: 'RPT' });
    } else {
      boletas.set(clave, { fecha: dato(xml, 'FchEmis'), monto: dato(xml, 'MntTotal') });
      envios.set(id, { estado: 'EPR' });
    }
    return id;
  };

  const atender = async (req: IncomingMessage, res: ServerResponse) => {
    const partes: Buffer[] = [];
    for await (const parte of req) partes.push(parte as Buffer);
    const cuerpo = Buffer.concat(partes);
    const url = new URL(req.url!, 'http://sii');
    const ruta = url.pathname.replace('/recursos/v1/', '');
    const responder = (texto: string, estado = 200) => res.writeHead(estado).end(texto);

    if (falla === 'error 500') return responder('Error interno', 500);
    if (falla === 'texto raro') return responder('<html>En mantención</html>');
    if (ruta === 'boleta.electronica.semilla') return responder(respuesta('00', '<SEMILLA>000123</SEMILLA>'));
    if (ruta === 'boleta.electronica.token') {
      const semilla = cuerpo.toString();
      if (!semilla.includes('<Semilla>000123</Semilla>') || !semilla.includes('<SignatureValue>')) return responder(respuesta('11', ''));
      token = `TOKEN${++tokens}`;
      return responder(respuesta('00', `<TOKEN>${token}</TOKEN>`));
    }
    if (falla === 'token vencido') {
      falla = null;
      token = '';
    }
    if (!token || req.headers.cookie !== `TOKEN=${token}`) return responder('{}', 401);

    if (ruta === 'boleta.electronica.envio' && req.method === 'POST') {
      const formulario = await new Response(cuerpo, { headers: { 'content-type': req.headers['content-type']! } }).formData();
      const xml = Buffer.from(await (formulario.get('archivo') as File).arrayBuffer()).toString('latin1');
      const rut = (quien: string) => `${formulario.get(`rut${quien}`)}-${formulario.get(`dv${quien}`)}`;
      if (rut('Company') !== dato(xml, 'RutEmisor') || rut('Sender') !== dato(xml, 'RutEnvia')) return responder('{}', 400);
      recibidos.push(xml);
      const trackid = recibir(xml);
      if (falla === 'cortar al recibir') return res.destroy();
      return responder(JSON.stringify({ trackid, estado: 'REC', fecha_recepcion: '2026-12-24 12:00:00' }));
    }
    const envio = /^boleta\.electronica\.envio\/\d+-[\dK]-(\d+)$/.exec(ruta);
    if (envio) {
      const resultado = envios.get(envio[1]);
      if (!resultado) return responder('{}', 404);
      const malas = resultado.detalle ? 1 : 0;
      return responder(JSON.stringify({
        estado: resultado.estado,
        estadistica: resultado.estado === 'EPR' ? [{ tipo: 39, informados: 1, aceptados: 1 - malas, rechazados: malas, reparos: 0 }] : [],
        detalle_rep_rech: malas ? [{ tipo: 39, folio: 1, estado: 'RCH', descripcion: 'Rechazado', error: [{ descripcion: resultado.detalle }] }] : [],
      }));
    }
    const documento = /^boleta\.electronica\/(.+)\/estado$/.exec(ruta);
    if (documento) {
      const boleta = boletas.get(documento[1]);
      const [dia, mes, anio] = url.searchParams.get('fechaEmision')!.split('-');
      const iguales = boleta?.monto === url.searchParams.get('monto') && boleta.fecha === `${anio}-${mes}-${dia}`;
      return responder(JSON.stringify({ codigo: !boleta ? 'FAU' : iguales ? 'DOK' : 'DNK' }));
    }
    return responder('{}', 404);
  };

  const servidor = createServer((req, res) => void atender(req, res));
  await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
  return {
    direccion: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
    recibidos,
    boletas,
    tokens: () => tokens,
    fallar: (cual: Falla | null) => { falla = cual; },
    cerrar: () => new Promise((listo) => { servidor.closeAllConnections(); servidor.close(listo); }),
  };
}
