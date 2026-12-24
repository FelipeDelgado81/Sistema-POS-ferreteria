import { createEnvelope, issueDocument, signEnvelope, toSiiRut, type Caf, type Certificate } from 'dte-sdk';
import { fechaChile } from '../fechas';

// La ferretería tal como la conoce el SII. Va en config.json, fuera de Git.
export interface ConfigBoleta {
  // Solo llevan boleta las ventas hechas desde este momento.
  desde: string;
  emisor: { rut: string; razonSocial: string; giro: string; direccion: string; comuna: string };
  // La resolución con que el SII autoriza a emitir.
  resolucion: { fecha: string; numero: number };
  // Valor de la UF al 31 de diciembre anterior: fija desde qué monto hay que identificar a quien compra.
  valorUf: number;
  // Si se declaró en el SII que también se emite boleta al pagar con tarjeta.
  conTarjeta?: boolean;
  // Avisa cuando quedan menos folios que estos.
  avisoFolios?: number;
  // Dirección de un SII simulado. Sin ella se usa el de ensayo, que no sale a la red.
  sii?: string;
}

const MEDIO = { efectivo: '1', tarjeta: '2', transferencia: '3' };
const UNIDAD: Record<string, string> = { unidad: 'UN', metro: 'MT', kilo: 'KG', litro: 'LT' };

export interface VentaBoleta {
  fecha: Date;
  medioPago: keyof typeof MEDIO;
  descuento: number;
  total: number;
  items: { nombre: string; unidad: string; cantidad: number; precio: number }[];
  cliente: { nombre: string; rut: string | null } | null;
}

interface Opciones {
  venta: VentaBoleta;
  folio: number;
  caf: Caf;
  certificado: Certificate;
  config: ConfigBoleta;
  ahora: Date;
}

const UF_CON_NOMBRE = 135;

// dte-sdk borra las comillas, y con ellas las pulgadas.
const nombreItem = (nombre: string) => nombre.replace(/([\d¼½¾])\s*["”″]/g, '$1 pulg').slice(0, 80);

function rutCliente(rut: string): string {
  try {
    return toSiiRut(rut);
  } catch (err) {
    throw new Error('El RUT de quien compra no es válido', { cause: err });
  }
}

// Devuelve el archivo firmado, listo para enviar: un sobre con una sola boleta. Se guarda
// y se envía tal cual, para que un reintento mande exactamente lo mismo.
export function crearBoleta({ venta, folio, caf, certificado, config, ahora }: Opciones): string {
  const { emisor, resolucion, valorUf } = config;
  const identificar = venta.total > UF_CON_NOMBRE * valorUf;
  const cliente = venta.cliente?.rut ? { rut: venta.cliente.rut, businessName: venta.cliente.nombre } : undefined;
  if (identificar && !cliente) {
    throw new Error(`Una venta sobre ${UF_CON_NOMBRE} UF necesita el nombre y el RUT de quien compra`);
  }

  const boleta = issueDocument({
    document: {
      type: 39,
      folio,
      issueDate: fechaChile(venta.fecha),
      issuer: {
        rut: emisor.rut,
        businessName: emisor.razonSocial,
        businessActivity: emisor.giro,
        address: emisor.direccion,
        commune: emisor.comuna,
      },
      receiver: identificar && cliente ? { ...cliente, rut: rutCliente(cliente.rut) } : undefined,
      items: venta.items.map((item) => ({
        name: nombreItem(item.nombre),
        quantity: item.cantidad,
        unit: UNIDAD[item.unidad],
        unitPrice: item.precio,
      })),
      globalAdjustments: venta.descuento > 0
        ? [{ kind: 'discount', valueType: 'amount', value: venta.descuento, description: 'Descuento' }]
        : [],
      options: { paymentMedium: MEDIO[venta.medioPago] },
      pricesIncludeVat: true,
      ufValue: valorUf,
    },
    caf,
    certificate: certificado,
    now: ahora,
    verify: true,
  });

  const total = boleta.header.totals.totalAmount;
  if (total !== venta.total) {
    throw new Error(`El total de la boleta ($${total}) no coincide con lo cobrado ($${venta.total})`);
  }
  if (!certificado.rut) throw new Error('El certificado digital no trae el RUT de su dueño');

  const sobre = createEnvelope({
    kind: 'receipt',
    documents: [boleta],
    cover: {
      issuerRut: emisor.rut,
      senderRut: certificado.rut,
      resolutionDate: resolucion.fecha,
      resolutionNumber: resolucion.numero,
    },
    now: ahora,
  });
  return signEnvelope(sobre, certificado).xml;
}
