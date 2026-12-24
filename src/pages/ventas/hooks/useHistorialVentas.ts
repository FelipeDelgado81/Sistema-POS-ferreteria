import { useState } from 'react';
import { extractError } from '@/lib/errores';
import type { VentasFiltros } from '@/types';
import {
  useVentasQuery,
  useVentaDetalle,
  useAnularVenta,
} from '@/hooks/queries/useVentasQuery';

// Mismo máximo que entrega GET /api/ventas.
const MAX_VENTAS = 200;

const FILTROS_INICIALES: VentasFiltros = {
  desde: '',
  hasta: '',
  medioPago: '',
  estado: '',
};

export function useHistorialVentas() {
  const [filtros, setFiltros] = useState<VentasFiltros>(FILTROS_INICIALES);
  const { data: ventas = [], isLoading: loading, isError } = useVentasQuery(filtros);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detalle = useVentaDetalle(selectedId);

  const anularMutation = useAnularVenta();
  const [ventaAAnular, setVentaMarcada] = useState<string | null>(null);
  const [devolverEfectivo, setDevolverEfectivo] = useState(true);
  const [anularError, setAnularError] = useState<string | null>(null);

  function setVentaAAnular(id: string | null) {
    setVentaMarcada(id);
    setDevolverEfectivo(true);
    setAnularError(null);
  }

  function setFiltro<K extends keyof VentasFiltros>(key: K, value: VentasFiltros[K]) {
    setFiltros((prev) => ({ ...prev, [key]: value }));
  }

  function limpiarFiltros() {
    setFiltros(FILTROS_INICIALES);
  }

  const totalPeriodo = ventas
    .filter((v) => v.estado === 'completada')
    .reduce((sum, v) => sum + v.total - v.devuelto, 0);

  async function handleAnular() {
    if (!ventaAAnular) return;
    try {
      await anularMutation.mutateAsync({ id: ventaAAnular, devolverEfectivo });
      setVentaAAnular(null);
      setSelectedId(null);
    } catch (err) {
      setAnularError(extractError(err));
    }
  }

  return {
    ventas,
    loading,
    isError,
    filtros,
    setFiltro,
    limpiarFiltros,
    totalPeriodo,
    listaIncompleta: ventas.length >= MAX_VENTAS,
    selectedId,
    setSelectedId,
    detalle,
    ventaAAnular,
    setVentaAAnular,
    devolverEfectivo,
    setDevolverEfectivo,
    handleAnular,
    anularError,
    anulando: anularMutation.isPending,
  };
}
