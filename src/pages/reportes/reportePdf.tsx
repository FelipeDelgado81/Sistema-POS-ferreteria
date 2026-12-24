import { Document, Page, View, Text } from '@react-pdf/renderer';
import { descargarPdf, styles } from '@/lib/pdf';
import type { ReporteData } from '@/types';

const formatCLP = (value: number) => `$${Math.round(value).toLocaleString('es-CL')}`;

interface ReporteDocProps {
  data: ReporteData;
  periodoLabel: string;
  generadoEl: string;
}

function ReporteDoc({ data, periodoLabel, generadoEl }: ReporteDocProps) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>Reporte Financiero — Ferretería ASR</Text>
          <Text style={styles.subtitle}>
            Periodo: {periodoLabel}  ·  Generado el {generadoEl}
          </Text>
        </View>

        <Text style={styles.sectionTitle}>Resumen</Text>
        <View style={styles.metricsRow}>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Ventas con IVA</Text>
            <Text style={styles.metricValue}>{formatCLP(data.ingresosBrutos)}</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Ventas sin IVA</Text>
            <Text style={styles.metricValue}>{formatCLP(data.ventasSinIva)}</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Costo sin IVA</Text>
            <Text style={styles.metricValue}>-{formatCLP(data.costoMercaderia)}</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Ganancia sin IVA</Text>
            <Text style={styles.metricValue}>{formatCLP(data.margenBruto)}</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Ventas (transacciones)</Text>
            <Text style={styles.metricValue}>{data.clientesAtendidos}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Evolución de Ventas</Text>
        <View style={styles.tableHeader}>
          <Text style={styles.cellLeft}>Periodo</Text>
          <Text style={styles.cellRight}>Ventas</Text>
        </View>
        {data.evolucionVentas.map((e) => (
          <View key={e.name} style={styles.tableRow}>
            <Text style={styles.cellLeft}>{e.name}</Text>
            <Text style={styles.cellRight}>{formatCLP(e.total)}</Text>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Ventas por Categoría</Text>
        <View style={styles.tableHeader}>
          <Text style={styles.cellLeft}>Categoría</Text>
          <Text style={styles.cellMid}>%</Text>
          <Text style={styles.cellRight}>Total</Text>
        </View>
        {data.ventasPorCategoria.length === 0 ? (
          <View style={styles.tableRow}>
            <Text style={styles.cellLeft}>Sin ventas en el periodo</Text>
          </View>
        ) : (
          data.ventasPorCategoria.map((c) => (
            <View key={c.name} style={styles.tableRow}>
              <Text style={styles.cellLeft}>{c.name}</Text>
              <Text style={styles.cellMid}>{c.value}%</Text>
              <Text style={styles.cellRight}>{formatCLP(c.total)}</Text>
            </View>
          ))
        )}

        <Text style={styles.footer} fixed>
          Sistema POS — Ferretería ASR · Documento generado automáticamente
        </Text>
      </Page>
    </Document>
  );
}

export async function descargarReportePDF(data: ReporteData, periodoLabel: string): Promise<void> {
  const generadoEl = new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago' });
  await descargarPdf(
    <ReporteDoc data={data} periodoLabel={periodoLabel} generadoEl={generadoEl} />,
    `reporte-${periodoLabel.toLowerCase().replace(/\s+/g, '-')}.pdf`,
  );
}
