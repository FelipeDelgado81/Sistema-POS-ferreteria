// Domain types — shared across frontend and API layer

export type Unidad = 'unidad' | 'metro' | 'kilo' | 'litro';

export interface Producto {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  categoryId: string | null;
  proveedorId: string | null;
  priceBuy: number;
  priceRetail: number;
  priceWholesale: number;
  unidad: Unidad;
  stock: number;
  minStock: number;
  active: boolean;
  // Se vendió sin que figurara en el stock y nadie lo ha contado desde entonces.
  porContar?: { cantidad: number; desde: string } | null;
}

export interface Categoria {
  id: string;
  name: string;
}

export interface Cliente {
  id: string;
  razonSocial: string;
  rut: string;
  direccion: string;
  email: string;
  telefono: string;
  tipo: 'Persona' | 'Empresa';
  deuda: number;
  createdAt: string;
}

export type FiadoEstado = 'pendiente' | 'pagado' | 'anulado';

export interface AbonoFiado {
  id: string;
  monto: number;
  fecha: string;
  notas: string | null;
  medioPago: MedioAbono;
  // Un pago que cubre varias deudas deja un abono en cada una, con el mismo pagoId.
  pagoId: string;
  usuario: string | null;
  anulado: { por: string | null; motivo: string | null } | null;
}

export interface Fiado {
  id: string;
  ventaId: string | null;
  clienteId: string;
  montoOriginal: number | null;
  // Lo que bajó la deuda por devolver productos.
  devuelto: number;
  saldoPendiente: number;
  estado: FiadoEstado;
  fecha: string;
  abonos: AbonoFiado[];
}

export interface AbonoForm {
  monto: number;
  medioPago: MedioAbono;
  notas?: string;
}

// Con monto cero, el abono solo se anula.
export interface CorregirAbonoForm {
  monto: number;
  medioPago: MedioAbono;
  motivo?: string;
}

export interface Proveedor {
  id: string;
  rut: string;
  razonSocial: string;
  contacto: string;
  telefono: string;
  email: string;
  createdAt: string;
}

export type MedioPago = 'efectivo' | 'tarjeta' | 'transferencia' | 'fiado' | 'mixto';
// Una deuda no se paga con otra deuda.
export type MedioAbono = Exclude<MedioPago, 'fiado' | 'mixto'>;
export type DescuentoTipo = 'none' | 'percent' | 'fixed';

export interface Descuento {
  tipo: DescuentoTipo;
  valor: number;
}

export type TipoPrecio = 'minorista' | 'mayorista';

export interface VentaItem {
  productoId: string;
  cantidad: number;
  // No figura en el stock, pero quien atiende confirmó que lo tiene.
  sinStock?: boolean;
}

export interface CreateVentaPayload {
  items: VentaItem[];
  medioPago: MedioPago;
  tipoPrecio: TipoPrecio;
  // Total que vio el vendedor: si el precio cambió, el servidor rechaza la venta.
  totalEsperado: number;
  descuentoTipo: DescuentoTipo;
  descuentoValor: number;
  clienteId?: string;
  montoRecibido?: number;
  // Solo en un pago mixto. El resto se paga en efectivo.
  montoTarjeta?: number;
  // Mientras valga, el servidor respeta sus precios y la marca como vendida.
  cotizacionId?: string;
}

export interface VentaResult {
  id: string;
}

export interface AnularVentaForm {
  motivo?: string;
  devolverEfectivo: boolean;
}

export type VentaEstado = 'completada' | 'anulada';

export interface VentaListItem {
  id: string;
  fecha: string;
  clienteNombre: string | null;
  subtotal: number;
  descuentoMonto: number;
  total: number;
  // Parte del total que se devolvió después.
  devuelto: number;
  medioPago: MedioPago;
  pagoEfectivo: number;
  estado: VentaEstado;
  numeroDte: string | null;
  vendedorNombre: string | null;
}

export interface DevolucionForm {
  items: { detalleId: string; cantidad: number }[];
  medio: MedioAbono;
  motivo?: string;
  // Los montos que se mostraron. Si ya son otros, no se guarda.
  esperado?: DevolucionMontos;
}

export interface DevolucionMontos {
  monto: number;
  efectivo: number;
  // A la tarjeta o por transferencia.
  otro: number;
  // Lo que baja la deuda de un fiado.
  deuda: number;
}

export interface Devolucion extends DevolucionMontos {
  id: string;
  fecha: string;
  motivo: string | null;
  usuario: string | null;
  medioOtro: MedioAbono | null;
  items: { productoNombre: string; unidad: Unidad; cantidad: number }[];
}

export interface VentaDetalleItem {
  id: string;
  productoId: string;
  productoNombre: string;
  codigo: string;
  unidad: Unidad;
  cantidad: number;
  cantidadDevuelta: number;
  precioUnitario: number;
  total: number;
}

export interface VentaDetalle extends VentaListItem {
  clienteRut: string | null;
  descuentoTipo: DescuentoTipo;
  descuentoValor: number;
  pagoTarjeta: number;
  // Pesos que se sumaron o restaron por pagar en efectivo.
  redondeo: number;
  montoRecibido: number | null;
  vuelto: number | null;
  mediosDevolucion: MedioAbono[];
  devoluciones: Devolucion[];
  items: VentaDetalleItem[];
}

export interface VentasFiltros {
  desde?: string;
  hasta?: string;
  medioPago?: MedioPago | '';
  estado?: VentaEstado | '';
}

// Cotizaciones
export type CotizacionEstado = 'vigente' | 'vencida' | 'vendida';

export interface CreateCotizacionPayload {
  items: VentaItem[];
  tipoPrecio: TipoPrecio;
  totalEsperado: number;
  descuentoTipo: DescuentoTipo;
  descuentoValor: number;
  clienteId?: string;
  // Último día en que valen los precios (YYYY-MM-DD).
  vence: string;
}

export interface CotizacionListItem {
  id: string;
  numero: number;
  fecha: string;
  vence: string;
  estado: CotizacionEstado;
  clienteId: string | null;
  clienteNombre: string | null;
  total: number;
  vendedorNombre: string | null;
  ventaId: string | null;
}

export interface CotizacionItem {
  // Vacío si el producto se borró.
  productoId: string | null;
  nombre: string;
  unidad: Unidad;
  cantidad: number;
  precioUnitario: number;
  // Vacío si el producto ya no se vende.
  precioHoy: number | null;
  total: number;
}

export interface Cotizacion extends CotizacionListItem {
  clienteRut: string | null;
  tipoPrecio: TipoPrecio;
  subtotal: number;
  descuentoTipo: DescuentoTipo;
  descuentoValor: number;
  descuentoMonto: number;
  items: CotizacionItem[];
}

export interface CotizacionesFiltros {
  buscar: string;
  estado: CotizacionEstado | '';
}

export interface CartItem extends Producto {
  quantity: number;
  // Confirmado: se vende aunque no figure en el stock.
  sinStock?: boolean;
}

// Dashboard
export interface DashboardVentaDia {
  name: string;
  total: number;
}

export interface DashboardTopProducto {
  nombre: string;
  unidad: Unidad;
  cantidad: number;
  total: number;
}

export interface DashboardData {
  ventasHoy: number;
  ventasHoyTrend: number | null;
  productosBajoStock: number;
  nuevosClientesMes: number;
  crecimientoSemanal: number | null;
  ventasSemana: DashboardVentaDia[];
  topProductos: DashboardTopProducto[];
}

// Panel del dueño. Las ventas incluyen IVA; la ganancia no.
export interface PanelPeriodo {
  ventas: number;
  ganancia: number;
  cantidad: number;
  // Porcentaje frente al período anterior; null si no hubo ventas para comparar.
  variacion: number | null;
}

export interface PanelDia {
  fecha: string;
  ventas: number;
  ganancia: number;
}

export interface PanelData {
  hoy: PanelPeriodo;
  mes: PanelPeriodo;
  dias: PanelDia[];
  // Lo pagado con varios medios viene repartido entre ellos.
  mediosPago: Record<Exclude<MedioPago, 'mixto'>, number>;
  productos: { nombre: string; unidad: Unidad; cantidad: number; ventas: number; ganancia: number }[];
  ventasSinCosto: number;
  fiados: { total: number; clientes: number; atrasado: number };
  inventario: {
    valor: number;
    sinCosto: number;
    bajoStock: number;
    // Vendidos sin que figuraran en el stock.
    porContar: number;
    porReponer: { nombre: string; unidad: Unidad; stock: number; minimo: number }[];
  };
}

// Reportes
export type ReportePeriodo = 'hoy' | 'semana' | 'mes' | 'trimestre' | 'anio';

export interface ReporteEvolucion {
  name: string;
  total: number;
}

export interface ReporteCategoria {
  name: string;
  value: number;
  total: number;
}

export interface ReporteData {
  ingresosBrutos: number;
  ventasSinIva: number;
  costoMercaderia: number;
  margenBruto: number;
  clientesAtendidos: number;
  evolucionVentas: ReporteEvolucion[];
  ventasPorCategoria: ReporteCategoria[];
}

export type Rol = 'admin' | 'seller';

export interface AuthUser {
  id: string;
  usuario: string;
  nombre: string;
  rol: Rol;
}

export interface Usuario extends AuthUser {
  activo: boolean;
}

// `password` vacía al editar: no se cambia.
export interface UsuarioForm {
  nombre: string;
  usuario: string;
  rol: Rol;
  password: string;
  activo: boolean;
}

export interface ApiError {
  error: string;
  details?: unknown;
}

// Form types
export interface ProductoForm {
  code: string;
  name: string;
  description?: string;
  category: string;
  categoryId?: string | null;
  proveedorId?: string | null;
  priceBuy: number;
  priceRetail: number;
  priceWholesale: number;
  unidad?: Unidad;
  stock: number;
  minStock: number;
  active?: boolean;
}

// Fila de un archivo: lo que no trae queda fuera, para no pisar lo que ya había.
export type ProductoImport = Pick<ProductoForm, 'code' | 'name' | 'category'> & Partial<ProductoForm>;

export interface AjusteStockForm {
  stockVisto: number;
  stockContado: number;
  motivo: string;
}

export interface BulkImportResult {
  creados: number;
  actualizados: number;
  errores: { fila: number; mensaje: string }[];
}

export interface ClienteForm {
  razonSocial: string;
  rut: string;
  tipo: 'persona' | 'empresa';
  telefono: string;
  email: string;
  direccion: string;
}

export interface ProveedorForm {
  razonSocial: string;
  rut: string;
  contacto: string;
  telefono: string;
  email: string;
}

// Ingresos de mercadería
export interface IngresoItem {
  productoId: string;
  productoNombre: string;
  unidad: Unidad;
  cantidad: number;
  costoUnitario: number;
  total: number;
}

export interface Ingreso {
  id: string;
  proveedorId: string | null;
  proveedorNombre: string;
  fecha: string;
  numeroDocumento: string;
  notas: string;
  total: number;
  items: IngresoItem[];
}

export interface CreateIngresoPayload {
  proveedorId: string;
  fecha: string;
  numeroDocumento: string;
  notas: string;
  items: Pick<IngresoItem, 'productoId' | 'cantidad' | 'costoUnitario'>[];
}

// Caja
export type CajaEstado = 'abierta' | 'cerrada';
export type MovimientoCajaTipo = 'ingreso' | 'retiro';
export type CajaLineaTipo =
  | 'apertura'
  | 'venta_efectivo'
  | 'venta_tarjeta'
  | 'venta_transferencia'
  | 'venta_fiado'
  | 'abono_tarjeta'
  | 'abono_transferencia'
  | 'devolucion'
  | 'ingreso'
  | 'retiro';

export interface CajaLinea {
  hora: string;
  tipo: CajaLineaTipo;
  descripcion: string;
  monto: number;
  usuario: string;
}

export interface CajaActual {
  id: string;
  fecha: string;
  estado: CajaEstado;
  fondoInicial: number;
  ventasEfectivo: number;
  ventasTarjeta: number;
  ventasTransferencia: number;
  ventasFiado: number;
  // Pagos de deudas que hay que calzar con el banco. No son ventas.
  abonosTarjeta: number;
  abonosTransferencia: number;
  ingresos: number;
  retiros: number;
  efectivoEsperado: number;
  efectivoFisico: number | null;
  diferencia: number | null;
  abiertaAt: string;
  cerradaAt: string | null;
  cerradaPor: string | null;
  lineas: CajaLinea[];
}

export type CierreCaja = Pick<
  CajaActual,
  'id' | 'fecha' | 'ventasEfectivo' | 'ventasTarjeta' | 'ventasTransferencia' | 'efectivoEsperado'
> & { efectivoFisico: number; diferencia: number };

export interface AbrirCajaForm {
  fondoInicial: number;
}

export interface MovimientoCajaForm {
  tipo: MovimientoCajaTipo;
  monto: number;
  descripcion: string;
}

export interface CerrarCajaForm {
  // Solo para cerrar una de otro día que quedó abierta.
  cajaId?: string;
  efectivoFisico: number;
}

export interface NotaPendiente {
  id: string;
  folio: number;
  monto: number;
}

export interface BoletaRechazada {
  id: string;
  folio: number;
  motivo: string;
}

export interface EstadoBoletas {
  activa: boolean;
  avisos: string[];
  rechazadas: BoletaRechazada[];
  // Boletas de ventas anuladas o devueltas, que necesitan una nota de crédito.
  notas: NotaPendiente[];
}

export interface Impresora {
  // El nombre que tiene en Windows. null: no se imprime nada.
  nombre: string | null;
  // Letras por línea: 48 en papel de 80 mm y 32 en el de 58 mm.
  ancho: 48 | 32;
  alVender: boolean;
  cajon: boolean;
  sinTildes: boolean;
  encabezado: string;
  pie: string;
}

export interface LineaTicket {
  texto: string;
  centro?: boolean;
  negrita?: boolean;
  grande?: boolean;
}
