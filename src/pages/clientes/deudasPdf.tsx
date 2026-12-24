import { Document, Page, View, Text } from '@react-pdf/renderer';
import { clp } from '@/lib/montos';
import { descargarPdf, styles } from '@/lib/pdf';
import type { DeudaCliente } from './resumirDeudas';

const fecha = (iso: string | Date) => new Date(iso).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' });

export function DeudasDoc({ deudas }: { deudas: DeudaCliente[] }) {
  const total = deudas.reduce((suma, d) => suma + d.total, 0);

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>Deudas de clientes — Ferretería ASR</Text>
          <Text style={styles.subtitle}>
            Al {fecha(new Date())}  ·  {deudas.length} {deudas.length === 1 ? 'cliente debe' : 'clientes deben'} {clp(total)}
          </Text>
        </View>

        <View style={styles.tableHeader} fixed>
          <Text style={styles.cellLeft}>Cliente</Text>
          <Text style={styles.cellRight}>Teléfono</Text>
          <Text style={styles.cellMid}>Compras</Text>
          <Text style={styles.cellRight}>Debe desde</Text>
          <Text style={styles.cellRight}>Total</Text>
        </View>
        {deudas.map((d, i) => (
          <View key={i} style={styles.tableRow} wrap={false}>
            <Text style={styles.cellLeft}>{d.cliente}</Text>
            <Text style={styles.cellRight}>{d.telefono || '—'}</Text>
            <Text style={styles.cellMid}>{d.compras}</Text>
            <Text style={styles.cellRight}>{fecha(d.desde)}</Text>
            <Text style={styles.cellRight}>{clp(d.total)}</Text>
          </View>
        ))}

        <Text style={styles.footer} fixed>
          Sistema POS — Ferretería ASR · Contiene datos de clientes: no lo compartas
        </Text>
      </Page>
    </Document>
  );
}

export const descargarDeudasPDF = (deudas: DeudaCliente[]) =>
  descargarPdf(<DeudasDoc deudas={deudas} />, 'deudas-de-clientes.pdf');
