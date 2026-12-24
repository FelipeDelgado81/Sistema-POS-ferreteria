import {
  createFetchTransport, createSiiClient, isDteError, queryDocumentStatus, queryUploadStatus, uploadEnvelope,
  type Certificate, type TokenCache,
} from 'dte-sdk';
import type { Sii } from './cola';

// Conexión directa con la API de boletas del SII, sin proveedor. Mientras no empiecen las
// pruebas con el SII solo acepta uno simulado, en este mismo computador.
const PERMITIDAS = ['127.0.0.1', 'localhost'];

export function validarDireccion(direccion: string): string {
  const url = URL.canParse(direccion) ? new URL(direccion) : null;
  if (!url || !PERMITIDAS.includes(url.hostname)) {
    throw new Error('Por ahora solo se puede conectar con un SII simulado en este computador');
  }
  return url.origin;
}

// Se muestra en pantalla: sin claves ni detalles técnicos.
function explicar(err: unknown): Error {
  const mensaje = (texto: string) => new Error(texto, { cause: err });
  if (!isDteError(err)) return err as Error;
  switch (err.code) {
    case 'TRANSPORT_FAILED':
    case 'TRANSPORT_TLS':
    case 'REQUEST_TIMEOUT':
      return mensaje('Sin conexión con el SII');
    case 'SII_HTTP_ERROR':
      return mensaje(`El SII respondió con un error (${err.details.httpStatus})`);
    case 'SII_SEED_FAILED':
    case 'SII_TOKEN_FAILED':
    case 'SII_TOKEN_INVALID':
      return mensaje('El SII no aceptó el certificado digital');
    default:
      return mensaje('El SII dio una respuesta que no se entiende');
  }
}

async function preguntar<T>(accion: () => Promise<T>): Promise<T> {
  try {
    return await accion();
  } catch (err) {
    throw explicar(err);
  }
}

const dato = (xml: string, etiqueta: string) => new RegExp(`<${etiqueta}>([^<]*)<`).exec(xml)?.[1] ?? '';

interface Opciones {
  direccion: string;
  certificado: Certificate;
  rutEmpresa: string;
  // La entrada al SII dura cerca de una hora: se guarda para no pedir una por cada boleta.
  sesiones: TokenCache;
}

export function siiDirecto({ direccion, certificado, rutEmpresa, sesiones }: Opciones): Sii {
  const origen = validarDireccion(direccion);
  const api = `${origen}/recursos/v1/boleta.electronica`;
  const enviarPorRed = createFetchTransport();
  const cliente = createSiiClient({
    environment: 'certification',
    certificate: certificado,
    companyRut: rutEmpresa,
    tokenCache: sesiones,
    receiptsChannel: 'rest',
    // Los reintentos los maneja la fila (cola.ts).
    retry: false,
    endpoints: {
      rest: {
        seed: `${api}.semilla`, token: `${api}.token`, upload: `${api}.envio`, status: `${api}.envio/`, documentStatus: `${api}/`,
      },
    },
    // La librería conoce las direcciones reales del SII: aquí no puede salir nada hacia otra.
    transport: async (pedido) => {
      if (new URL(pedido.url).origin !== origen) throw new Error('Dirección del SII no permitida');
      return enviarPorRed(pedido);
    },
  });

  return {
    enviar: (xml) =>
      preguntar(async () => (await uploadEnvelope(cliente, { envelope: { kind: 'receipt', xml } })).trackId),

    consultar: (trackId) =>
      preguntar(async () => {
        const { status, message, documents } = await queryUploadStatus(cliente, { trackId, channel: 'rest' });
        if (status === 'accepted' || status === 'acceptedWithObjections') return { estado: 'aceptada' };
        if (status === 'pending') return { estado: 'procesando' };
        if (status === 'rejected' || status === 'partiallyRejected') {
          const motivos = documents.flatMap((d) => d.errors.map((e) => e.detail || e.description)).filter(Boolean);
          return { estado: 'rechazada', detalle: motivos.join('; ') || message };
        }
        throw new Error(`El SII respondió un estado desconocido: ${message}`);
      }),

    buscar: (xml) =>
      preguntar(async () => {
        const { status, message } = await queryDocumentStatus(cliente, {
          type: 39,
          folio: Number(dato(xml, 'Folio')),
          issueDate: dato(xml, 'FchEmis'),
          totalAmount: Number(dato(xml, 'MntTotal')),
          receiverRut: dato(xml, 'RUTRecep'),
          channel: 'rest',
        });
        if (status === 'notReceived') return 'no';
        if (status === 'receivedWithMismatch') return 'distinta';
        if (status === 'received' || status === 'modified' || status === 'cancelled') return 'recibida';
        throw new Error(`El SII no pudo decir si tiene la boleta: ${message}`);
      }),
  };
}
