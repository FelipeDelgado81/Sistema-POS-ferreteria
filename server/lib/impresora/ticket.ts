// Una línea ya acomodada al ancho del papel. `grande` ocupa el doble por letra.
export interface Linea {
  texto: string;
  centro?: boolean;
  negrita?: boolean;
  grande?: boolean;
}

export interface FormatoTicket {
  // Letras por línea: 48 en papel de 80 mm y 32 en el de 58 mm.
  ancho: number;
  encabezado: string;
  pie: string;
}

export interface VentaTicket {
  id: string;
  fecha: Date;
  estado: string;
  vendedorNombre: string | null;
  clienteNombre: string | null;
  medioPago: string;
  subtotal: number;
  descuentoMonto: number;
  total: number;
  devuelto: number;
  redondeo: number;
  pagoEfectivo: number;
  pagoTarjeta: number;
  montoRecibido: number | null;
  vuelto: number | null;
  items: { productoNombre: string; unidad: string; cantidad: number; precioUnitario: number; total: number }[];
}

const UNIDAD: Record<string, string> = { unidad: 'un', metro: 'm', kilo: 'kg', litro: 'L' };

const numero = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 3 });
const plata = (n: number) => `${n < 0 ? '-' : ''}$${numero(Math.abs(Math.round(n)))}`;

const formatoFecha = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric',
});
const formatoHora = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// Corta entre palabras, y una palabra más larga que el papel, donde caiga.
function partir(texto: string, ancho: number): string[] {
  const lineas: string[] = [];
  let actual = '';
  for (let palabra of texto.split(/\s+/).filter(Boolean)) {
    if (actual && actual.length + 1 + palabra.length <= ancho) {
      actual += ` ${palabra}`;
      continue;
    }
    if (actual) lineas.push(actual);
    while (palabra.length > ancho) {
      lineas.push(palabra.slice(0, ancho));
      palabra = palabra.slice(ancho);
    }
    actual = palabra;
  }
  return actual ? [...lineas, actual] : lineas;
}

// Un texto a cada orilla. Si no caben juntos, el de la derecha baja a la línea siguiente.
function orillas(izquierda: string, derecha: string, ancho: number): string[] {
  const espacio = ancho - izquierda.length - derecha.length;
  if (espacio > 0) return [izquierda + ' '.repeat(espacio) + derecha];
  return [...partir(izquierda, ancho), ...partir(derecha, ancho).map((t) => t.padStart(ancho))];
}

// Todavía no se emiten boletas válidas, así que el ticket siempre dice que no lo es.
export function crearTicket(venta: VentaTicket, formato: FormatoTicket, { copia = false } = {}): Linea[] {
  const { ancho } = formato;
  const lineas: Linea[] = [];
  const agregar = (textos: string[], estilo: Omit<Linea, 'texto'> = {}) =>
    lineas.push(...textos.map((texto) => ({ texto, ...estilo })));
  const fila = (izquierda: string, derecha: string) => agregar(orillas(izquierda, derecha, ancho));
  const centrado = (texto: string, estilo: Omit<Linea, 'texto'> = {}) =>
    agregar(partir(texto, estilo.grande ? ancho / 2 : ancho), { centro: true, ...estilo });
  const raya = (letra = '-') => agregar([letra.repeat(ancho)]);

  const [nombre, ...datos] = formato.encabezado.split('\n');
  centrado(nombre, { grande: true, negrita: true });
  datos.forEach((dato) => centrado(dato));

  raya('=');
  centrado('COMPROBANTE DE VENTA', { negrita: true });
  centrado('NO ES BOLETA', { negrita: true });
  if (copia) centrado('COPIA', { negrita: true });
  if (venta.estado === 'anulada') centrado('VENTA ANULADA', { negrita: true });
  raya('=');

  fila(`Fecha: ${formatoFecha.format(venta.fecha)}`, `Hora: ${formatoHora.format(venta.fecha)}`);
  fila(`Venta: ${venta.id.slice(0, 8)}`, venta.vendedorNombre ? `Atendió: ${venta.vendedorNombre}` : '');
  if (venta.clienteNombre) agregar(partir(`Cliente: ${venta.clienteNombre}`, ancho));
  raya();

  for (const item of venta.items) {
    agregar(partir(item.productoNombre, ancho));
    fila(`  ${numero(item.cantidad)} ${UNIDAD[item.unidad]} × ${plata(item.precioUnitario)}`, plata(item.total));
  }
  raya();

  if (venta.descuentoMonto > 0) {
    fila('Subtotal', plata(venta.subtotal));
    fila('Descuento', plata(-venta.descuentoMonto));
  }
  agregar(orillas('TOTAL', plata(venta.total), ancho / 2), { grande: true, negrita: true });
  if (venta.redondeo !== 0) fila('Redondeo del efectivo', plata(venta.redondeo));

  if (venta.medioPago === 'fiado') fila('Fiado: queda por pagar', plata(venta.total));
  if (venta.medioPago === 'transferencia') fila('Transferencia', plata(venta.total));
  if (venta.pagoTarjeta > 0) fila('Tarjeta', plata(venta.pagoTarjeta));
  if (venta.pagoEfectivo > 0) {
    fila('Efectivo', plata(venta.pagoEfectivo));
    if (venta.montoRecibido != null) {
      fila('Recibido', plata(venta.montoRecibido));
      fila('Vuelto', plata(venta.vuelto ?? 0));
    }
  }
  if (venta.devuelto > 0 && venta.estado !== 'anulada') fila('Devuelto después', plata(-venta.devuelto));

  if (formato.pie.trim()) {
    raya();
    formato.pie.split('\n').forEach((texto) => centrado(texto));
  }
  return lineas;
}
