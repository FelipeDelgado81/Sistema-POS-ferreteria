import type { ReactElement } from 'react';
import { StyleSheet, pdf, type DocumentProps } from '@react-pdf/renderer';

// Pesa bastante: se importa solo desde lo que se carga al descargar un PDF.

const ASR_BLUE = '#0057B8';

export const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, color: '#1e293b', fontFamily: 'Helvetica' },
  header: { marginBottom: 24, borderBottom: `2 solid ${ASR_BLUE}`, paddingBottom: 12 },
  title: { fontSize: 18, fontFamily: 'Helvetica-Bold', color: ASR_BLUE },
  subtitle: { fontSize: 10, color: '#64748b', marginTop: 4 },
  sectionTitle: { fontSize: 12, fontFamily: 'Helvetica-Bold', marginTop: 20, marginBottom: 8 },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricCard: {
    width: '47%',
    border: '1 solid #e2e8f0',
    borderRadius: 6,
    padding: 12,
  },
  metricLabel: { fontSize: 9, color: '#64748b' },
  metricValue: { fontSize: 14, fontFamily: 'Helvetica-Bold', marginTop: 4 },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    paddingVertical: 6,
    paddingHorizontal: 8,
    fontFamily: 'Helvetica-Bold',
    fontSize: 9,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderBottom: '1 solid #f1f5f9',
  },
  cellLeft: { flex: 1 },
  cellRight: { width: 120, textAlign: 'right' },
  cellMid: { width: 60, textAlign: 'right' },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 40,
    right: 40,
    fontSize: 8,
    color: '#94a3b8',
    textAlign: 'center',
    borderTop: '1 solid #e2e8f0',
    paddingTop: 8,
  },
});

export async function descargarPdf(documento: ReactElement<DocumentProps>, nombre: string): Promise<void> {
  const url = URL.createObjectURL(await pdf(documento).toBlob());
  const link = document.createElement('a');
  link.href = url;
  link.download = nombre;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
