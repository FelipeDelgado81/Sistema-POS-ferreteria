import { calcularPanel, type Panel } from './panel';

// Lo único que sale de la ferretería: totales de ventas y ganancia. Los campos se
// eligen uno por uno, para que un dato nuevo del panel no se publique solo.
export interface ResumenCelular extends Pick<Panel, 'hoy' | 'mes' | 'dias'> {
  actualizado: string;
  bajoStock: number;
}

const periodo = ({ ventas, ganancia, cantidad, variacion }: Panel['hoy']) => ({ ventas, ganancia, cantidad, variacion });

export const resumenCelular = (panel: Panel, ahora: Date): ResumenCelular => ({
  actualizado: ahora.toISOString(),
  hoy: periodo(panel.hoy),
  mes: periodo(panel.mes),
  dias: panel.dias.map(({ fecha, ventas, ganancia }) => ({ fecha, ventas, ganancia })),
  bajoStock: panel.inventario.bajoStock,
});

export async function enviarResumen(resumen: ResumenCelular, pagina: string, clave: string): Promise<void> {
  const url = new URL('/resumen', pagina);
  if (url.protocol !== 'https:') throw new Error('La dirección de la página debe empezar con https://');

  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(resumen),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`La página del celular respondió ${res.status}`);
}

const CADA_MS = 5 * 60 * 1000;

// Solo si se activó con `npm run celular`. Sin internet no pasa nada: se reintenta
// a los 5 minutos, y en el registro queda una sola línea por corte.
export function programarResumen(): void {
  const { RESUMEN_URL: pagina, RESUMEN_CLAVE: clave } = process.env;
  if (!pagina || !clave) return;

  let fallando = false;
  const enviar = async () => {
    try {
      const ahora = new Date();
      await enviarResumen(resumenCelular(await calcularPanel(ahora), ahora), pagina, clave);
      if (fallando) console.log(`${ahora.toISOString()} El resumen para el celular se volvió a enviar`);
      fallando = false;
    } catch (err) {
      if (!fallando) console.error(`${new Date().toISOString()} No se envía el resumen al celular: ${(err as Error).message}`);
      fallando = true;
    }
  };
  void enviar();
  setInterval(enviar, CADA_MS);
}
