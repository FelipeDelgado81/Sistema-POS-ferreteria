import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import Panel from '@/pages/panel/Panel';
import type { CajaActual, PanelData } from '@/types';

vi.mock('@/services/panelService', () => ({ getPanel: vi.fn() }));
vi.mock('@/services/cajaService', () => ({
  getCajaActual: vi.fn(),
  getCajaPendiente: vi.fn(),
  getCierresCaja: vi.fn(),
}));
import { getPanel } from '@/services/panelService';
import { getCajaActual, getCajaPendiente, getCierresCaja } from '@/services/cajaService';

const datos: PanelData = {
  hoy: { ventas: 119000, ganancia: 30000, cantidad: 4, variacion: 12 },
  mes: { ventas: 1190000, ganancia: 250000, cantidad: 40, variacion: -8 },
  dias: [{ fecha: '2026-12-23', ventas: 119000, ganancia: 30000 }],
  mediosPago: { efectivo: 600000, tarjeta: 400000, transferencia: 190000, fiado: 0 },
  productos: [{ nombre: 'Taladro', unidad: 'unidad', cantidad: 2, ventas: 90000, ganancia: 21000 }],
  ventasSinCosto: 0,
  fiados: { total: 45000, clientes: 3, atrasado: 0 },
  inventario: { valor: 5000000, sinCosto: 0, bajoStock: 0, porContar: 0, porReponer: [] },
};
const caja: CajaActual = {
  id: 'c', fecha: '2026-12-23', estado: 'abierta', fondoInicial: 1000, ventasEfectivo: 500, ventasTarjeta: 0,
  ventasTransferencia: 0, ventasFiado: 0, abonosTarjeta: 0, abonosTransferencia: 0, ingresos: 0, retiros: 0, efectivoEsperado: 71500, efectivoFisico: null,
  diferencia: null, abiertaAt: '2026-12-23T13:00:00Z', cerradaAt: null, cerradaPor: null, lineas: [],
};

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><Panel /></MemoryRouter>
    </QueryClientProvider>,
  );
const seccion = async (nombre: string) => within(await screen.findByRole('region', { name: nombre }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getPanel).mockResolvedValue(datos);
  vi.mocked(getCajaActual).mockResolvedValue(null);
  vi.mocked(getCajaPendiente).mockResolvedValue(null);
  vi.mocked(getCierresCaja).mockResolvedValue([]);
});

it('muestra ventas y ganancia de hoy y del mes, con su comparación', async () => {
  abrir();
  const hoy = await seccion('Hoy');
  expect(hoy.getByText('$119.000')).toBeInTheDocument();
  expect(hoy.getByText('$30.000')).toBeInTheDocument();
  expect(hoy.getByText(/12% más que el mismo día de la semana pasada/)).toBeInTheDocument();
  const mes = await seccion('Este mes');
  expect(mes.getByText('$250.000')).toBeInTheDocument();
  expect(mes.getByText(/8% menos que el mes pasado/)).toBeInTheDocument();
  // 250.000 de 1.000.000 sin IVA.
  expect(mes.getByText(/25% de las ventas sin IVA/)).toBeInTheDocument();
});

it('sin nada pendiente lo dice', async () => {
  abrir();
  expect((await seccion('Para revisar')).getByText('Todo en orden')).toBeInTheDocument();
});

it('reúne lo que hay que revisar, con el enlace para resolverlo', async () => {
  vi.mocked(getPanel).mockResolvedValue({
    ...datos,
    ventasSinCosto: 80000,
    fiados: { total: 45000, clientes: 3, atrasado: 20000 },
    inventario: { ...datos.inventario, sinCosto: 6, bajoStock: 2, porContar: 1 },
  });
  vi.mocked(getCajaPendiente).mockResolvedValue({ ...caja, fecha: '2026-12-22' });
  vi.mocked(getCierresCaja).mockResolvedValue([{
    id: 'x', fecha: '2026-12-21', ventasEfectivo: 0, ventasTarjeta: 0, ventasTransferencia: 0,
    efectivoEsperado: 5000, efectivoFisico: 4000, diferencia: -1000,
  }]);
  abrir();
  const avisos = await seccion('Para revisar');
  expect(await avisos.findByRole('link', { name: /La caja del 22-12-2026 quedó abierta/ })).toHaveAttribute('href', '/caja');
  expect(avisos.getByRole('link', { name: /Faltante de \$1\.000 en el cierre del 21-12-2026/ })).toHaveAttribute('href', '/caja');
  expect(avisos.getByRole('link', { name: /\$80\.000 .*ganancia real es menor/ })).toHaveAttribute('href', '/inventario');
  expect(avisos.getByRole('link', { name: /\$20\.000 .*más de 30 días/ })).toHaveAttribute('href', '/clientes');
  expect(avisos.getByRole('link', { name: /Hay que contar 1 producto/ })).toHaveAttribute('href', '/inventario');
  expect(avisos.getByRole('link', { name: /2 productos/ })).toHaveAttribute('href', '/inventario');
});

it('muestra el efectivo que debería haber en la caja de hoy', async () => {
  vi.mocked(getCajaActual).mockResolvedValue(caja);
  abrir();
  expect(await (await seccion('Caja de hoy')).findByText('$71.500')).toBeInTheDocument();
});

it('avisa si no se pudo cargar', async () => {
  vi.mocked(getPanel).mockRejectedValue(new Error('x'));
  abrir();
  expect(await screen.findByText('No se pudo cargar el panel.')).toBeInTheDocument();
});
