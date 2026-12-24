import { useState } from 'react';
import type { CajaActual, MovimientoCajaTipo } from '@/types';
import {
  useCajaActual,
  useCajaPendiente,
  useAbrirCaja,
  useRegistrarMovimiento,
  useCerrarCaja,
} from '@/hooks/queries/useCajaQuery';

type ModalActivo = 'abrir' | 'movimiento' | 'cerrar' | null;

export function useCaja() {
  const { data: caja, isLoading: loading, isError } = useCajaActual();
  const { data: pendiente = null } = useCajaPendiente();
  const abrirMutation = useAbrirCaja();
  const movimientoMutation = useRegistrarMovimiento();
  const cerrarMutation = useCerrarCaja();

  const [modalActivo, setModalActivo] = useState<ModalActivo>(null);
  const [movimientoTipo, setMovimientoTipo] = useState<MovimientoCajaTipo>('ingreso');

  const [fondoInicial, setFondoInicial] = useState('');
  const [montoMovimiento, setMontoMovimiento] = useState('');
  const [descripcionMovimiento, setDescripcionMovimiento] = useState('');
  const [efectivoFisico, setEfectivoFisico] = useState('');

  const cajaAbierta = caja?.estado === 'abierta';

  // La que se está cerrando: la de hoy o una olvidada.
  const [olvidada, setOlvidada] = useState<CajaActual | null>(null);
  const efectivoEsperado = (olvidada ?? caja)?.efectivoEsperado ?? 0;
  const diferencia = Number(efectivoFisico || 0) - efectivoEsperado;

  function cerrarModal() {
    setModalActivo(null);
  }

  function openAbrir() {
    setFondoInicial('');
    setModalActivo('abrir');
  }

  function openMovimiento(tipo: MovimientoCajaTipo) {
    setMovimientoTipo(tipo);
    setMontoMovimiento('');
    setDescripcionMovimiento('');
    setModalActivo('movimiento');
  }

  function openCerrar(otra: CajaActual | null = null) {
    setOlvidada(otra);
    setEfectivoFisico('');
    setModalActivo('cerrar');
  }

  async function handleAbrir() {
    const monto = Number(fondoInicial);
    if (!Number.isFinite(monto) || monto < 0) return;
    await abrirMutation.mutateAsync({ fondoInicial: monto });
    cerrarModal();
  }

  async function handleMovimiento() {
    const monto = Number(montoMovimiento);
    if (!Number.isFinite(monto) || monto <= 0) return;
    await movimientoMutation.mutateAsync({
      tipo: movimientoTipo,
      monto,
      descripcion: descripcionMovimiento.trim(),
    });
    cerrarModal();
  }

  async function handleCerrar() {
    const monto = Number(efectivoFisico);
    if (!Number.isFinite(monto) || monto < 0) return;
    await cerrarMutation.mutateAsync({ ...(olvidada && { cajaId: olvidada.id }), efectivoFisico: monto });
    cerrarModal();
  }

  return {
    caja,
    pendiente,
    olvidada,
    loading,
    isError,
    cajaAbierta,
    modalActivo,
    movimientoTipo,
    fondoInicial,
    setFondoInicial,
    montoMovimiento,
    setMontoMovimiento,
    descripcionMovimiento,
    setDescripcionMovimiento,
    efectivoFisico,
    setEfectivoFisico,
    efectivoEsperado,
    diferencia,
    openAbrir,
    openMovimiento,
    openCerrar,
    cerrarModal,
    handleAbrir,
    handleMovimiento,
    handleCerrar,
    saving:
      abrirMutation.isPending ||
      movimientoMutation.isPending ||
      cerrarMutation.isPending,
  };
}
