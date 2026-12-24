// Las cantidades se guardan con 3 decimales: hasta el gramo, el milímetro o el mililitro.
export const redondearCantidad = (valor: number) => Math.round(valor * 1000) / 1000;

export const esCantidad = (valor: unknown): valor is number =>
  typeof valor === 'number' && Number.isFinite(valor) && valor > 0 && redondearCantidad(valor) === valor;

export const CANTIDAD_INVALIDA = 'La cantidad debe ser mayor a cero, con hasta 3 decimales';
