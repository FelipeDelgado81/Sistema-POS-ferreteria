// Los precios de venta incluyen IVA; los costos se guardan sin IVA, como vienen
// en la factura del proveedor. Para compararlos hay que quitárselo a la venta.
export const IVA = 0.19;

export const sinIva = (monto: number) => Math.round(monto / (1 + IVA));
