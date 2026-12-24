import type { Cliente, Fiado } from '@/types';

export interface DeudaCliente {
  cliente: string;
  telefono: string;
  compras: number;
  // La compra sin pagar más antigua.
  desde: string;
  total: number;
}

// Una fila por cliente que debe, primero la deuda más antigua.
export function resumirDeudas(clientes: Cliente[], pendientes: Fiado[]): DeudaCliente[] {
  return clientes
    .flatMap((c) => {
      const suyos = pendientes.filter((f) => f.clienteId === c.id);
      if (suyos.length === 0) return [];
      return [{
        cliente: c.razonSocial,
        telefono: c.telefono,
        compras: suyos.length,
        desde: suyos.map((f) => f.fecha).sort()[0],
        total: suyos.reduce((suma, f) => suma + f.saldoPendiente, 0),
      }];
    })
    .sort((a, b) => a.desde.localeCompare(b.desde));
}
