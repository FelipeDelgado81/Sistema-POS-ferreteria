import type { Sii } from './cola';

// Hace de SII sin salir del computador: recibe todo y lo acepta. No usa la red.
export function siiDeEnsayo(): Sii {
  let envios = 0;
  return {
    enviar: async () => `ENSAYO-${++envios}`,
    consultar: async () => ({ estado: 'aceptada' }),
  };
}
