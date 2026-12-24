// Las cantidades se guardan con 3 decimales: hasta el gramo, el milímetro o el mililitro.
export const redondearCantidad = (valor: number) => Math.round(valor * 1000) / 1000;

export const esCantidad = (valor: unknown): valor is number =>
  typeof valor === 'number' && valor > 0 && valor < 1_000_000 && redondearCantidad(valor) === valor;

export const CANTIDAD_INVALIDA = 'La cantidad debe ser mayor a cero y menor a un millón, con hasta 3 decimales';
