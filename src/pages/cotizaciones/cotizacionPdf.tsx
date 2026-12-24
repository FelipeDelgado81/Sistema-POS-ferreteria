import { Document, Page, View, Text, StyleSheet, pdf } from '@react-pdf/renderer';
import { descargar, imprimirPdf } from '@/lib/archivos';
import { formatearCantidad } from '@/lib/cantidades';
import { clp } from '@/lib/montos';
import type { Cotizacion } from '@/types';
import { dia, fechaCorta } from './formato';

const ASR_BLUE = '#0057B8';

const styles = StyleSheet.create({
  page: { padding: 40, paddingBottom: 72, fontSize: 10, color: '#1e293b', fontFamily: 'Helvetica' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    borderBottom: `2 solid ${ASR_BLUE}`,
    paddingBottom: 12,
  },
  negocio: { fontSize: 18, fontFamily: 'Helvetica-Bold', color: ASR_BLUE },
  titulo: { fontSize: 14, fontFamily: 'Helvetica-Bold' },
  aviso: { marginTop: 12, padding: 8, backgroundColor: '#f1f5f9', fontFamily: 'Helvetica-Bold' },
  datos: { marginTop: 12, marginBottom: 16, lineHeight: 1.5 },
  fila: { flexDirection: 'row', paddingVertical: 5, paddingHorizontal: 8, borderBottom: '1 solid #e2e8f0' },
  encabezado: { backgroundColor: '#f1f5f9', fontFamily: 'Helvetica-Bold', fontSize: 9 },
  producto: { flex: 1, paddingRight: 8 },
  cantidad: { width: 80, textAlign: 'right' },
  monto: { width: 90, textAlign: 'right' },
  totales: { marginTop: 12, marginLeft: 'auto', width: 220 },
  totalFila: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 3 },
  total: { fontSize: 14, fontFamily: 'Helvetica-Bold', color: ASR_BLUE },
  pie: {
    position: 'absolute',
    bottom: 28,
    left: 40,
    right: 40,
    fontSize: 8,
    color: '#64748b',
    textAlign: 'center',
    borderTop: '1 solid #e2e8f0',
    paddingTop: 8,
  },
});

export function CotizacionDoc({ cotizacion: c }: { cotizacion: Cotizacion }) {
  return (
    <Document title={`Cotización N° ${c.numero}`}>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.negocio}>Ferretería ASR</Text>
          <Text style={styles.titulo}>{`Cotización N° ${c.numero}`}</Text>
        </View>

        <Text style={styles.aviso}>No es una boleta ni una factura, y no acredita una compra.</Text>

        <View style={styles.datos}>
          <Text>{`Fecha: ${fechaCorta(c.fecha)}`}</Text>
          <Text>{`Precios válidos hasta: ${dia(c.vence)}`}</Text>
          {c.clienteNombre && <Text>{`Cliente: ${[c.clienteNombre, c.clienteRut].filter(Boolean).join(' · ')}`}</Text>}
          {c.vendedorNombre && <Text>{`Atendido por: ${c.vendedorNombre}`}</Text>}
        </View>

        <View style={[styles.fila, styles.encabezado]} fixed>
          <Text style={styles.producto}>Producto</Text>
          <Text style={styles.cantidad}>Cantidad</Text>
          <Text style={styles.monto}>Precio</Text>
          <Text style={styles.monto}>Total</Text>
        </View>
        {c.items.map((it, i) => (
          <View key={i} style={styles.fila} wrap={false}>
            <Text style={styles.producto}>{it.nombre}</Text>
            <Text style={styles.cantidad}>{formatearCantidad(it.cantidad, it.unidad)}</Text>
            <Text style={styles.monto}>{clp(it.precioUnitario)}</Text>
            <Text style={styles.monto}>{clp(it.total)}</Text>
          </View>
        ))}

        <View style={styles.totales} wrap={false}>
          {c.descuentoMonto > 0 && (
            <>
              <View style={styles.totalFila}>
                <Text>Subtotal</Text>
                <Text>{clp(c.subtotal)}</Text>
              </View>
              <View style={styles.totalFila}>
                <Text>Descuento</Text>
                <Text>{`-${clp(c.descuentoMonto)}`}</Text>
              </View>
            </>
          )}
          <View style={[styles.totalFila, styles.total]}>
            <Text>Total</Text>
            <Text>{clp(c.total)}</Text>
          </View>
        </View>

        <Text style={styles.pie} fixed>
          Precios con IVA incluido. Esta cotización no reserva los productos: su entrega depende del stock al comprar.
        </Text>
      </Page>
    </Document>
  );
}

const crearPdf = (cotizacion: Cotizacion) => pdf(<CotizacionDoc cotizacion={cotizacion} />).toBlob();

export async function descargarCotizacion(cotizacion: Cotizacion): Promise<void> {
  descargar(await crearPdf(cotizacion), `cotizacion-${cotizacion.numero}.pdf`);
}

export async function imprimirCotizacion(cotizacion: Cotizacion): Promise<void> {
  imprimirPdf(await crearPdf(cotizacion));
}
