// Página privada con el resumen de la ferretería, para verla desde el celular.
// Corre en Cloudflare. El computador de la ferretería le envía los totales y el
// dueño entra con su clave. Nadie puede llegar desde aquí al computador.
// Se publica con `npm run celular`.
import type { ResumenCelular } from '../server/lib/resumen';

interface Almacen {
  get<T>(clave: string): Promise<T | undefined>;
  put(clave: string, valor: unknown): Promise<void>;
}

interface Secretos {
  CLAVE_DUENO?: string;
  CLAVE_ENVIO?: string;
}

interface Env extends Secretos {
  RESUMEN: {
    idFromName(nombre: string): unknown;
    get(id: any): { fetch(req: Request): Promise<Response> };
  };
}

const MINUTO = 60 * 1000;
const DURACION = 90 * 24 * 60 * MINUTO;
const MAX_BYTES = 20_000;
const MAX_INGRESO = 1000;

async function firmar(texto: string, clave: string): Promise<string> {
  const codificar = (t: string) => new TextEncoder().encode(t);
  const llave = await crypto.subtle.importKey('raw', codificar(clave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign('HMAC', llave, codificar(texto));
  return [...new Uint8Array(firma)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Compara las firmas y no los textos: lo que demora no da pistas de la clave.
const iguales = async (a: string, b: string, clave: string) => (await firmar(a, clave)) === (await firmar(b, clave));

const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const esPeriodo = (p: any) =>
  esNumero(p?.ventas) && esNumero(p.ganancia) && esNumero(p.cantidad) && (p.variacion === null || esNumero(p.variacion));
const esDia = (d: any) => /^\d{4}-\d{2}-\d{2}$/.test(d?.fecha) && esNumero(d.ventas) && esNumero(d.ganancia);

const esResumen = (r: any): r is ResumenCelular =>
  typeof r?.actualizado === 'string' && !Number.isNaN(Date.parse(r.actualizado)) &&
  esPeriodo(r.hoy) && esPeriodo(r.mes) && esNumero(r.bajoStock) &&
  Array.isArray(r.dias) && r.dias.length > 0 && r.dias.length <= 31 && r.dias.every(esDia);

const money = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('es-CL')}`;
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const fechaChile = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ms);
const dia = (fecha: string, formato: Intl.DateTimeFormatOptions) =>
  mayuscula(new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', ...formato }).format(new Date(`${fecha}T00:00:00Z`)).replace(',', ''));

const ESTILO = `
:root{color-scheme:light;font-family:system-ui,sans-serif;color:#1f2937;background:#f4f6f8}
body{margin:0 auto;max-width:32rem;padding:1rem}
h1{font-size:1.25rem;margin:.5rem 0 0}h2{font-size:1rem;margin:0 0 .75rem}
p{margin:.25rem 0}.gris{color:#5b6472;font-size:.875rem}
section,form{background:#fff;border-radius:1rem;padding:1.25rem;margin:1rem 0;box-shadow:0 1px 2px #0001}
.dos{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.dos b{display:block;font-size:1.5rem}
svg{display:block;width:100%;height:7rem;fill:#0057b8}
table{width:100%;border-collapse:collapse;margin-top:1rem;font-size:.875rem;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:.5rem 0;border-top:1px solid #e5e9ef}th:first-child,td:first-child{text-align:left}
label{display:block;font-weight:600}
input,button{box-sizing:border-box;width:100%;font:inherit;padding:.75rem;border-radius:.5rem;margin-top:.5rem}
input{border:1px solid #9aa3af}button{border:0;background:#0057b8;color:#fff;font-weight:600}
.error{color:#b9151b}`;

function responder(cuerpo: string, estado = 200, extra: Record<string, string> = {}): Response {
  return new Response(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">` +
      `<meta http-equiv="refresh" content="300;url=/"><title>Ferretería</title><style>${ESTILO}</style></head><body>${cuerpo}</body></html>`,
    {
      status: estado,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        ...extra,
      },
    },
  );
}

const ingreso = (error = '', estado = 200) =>
  responder(
    `<h1>Ferretería</h1><form method="post" action="/entrar"><label for="clave">Clave</label>` +
      `<input id="clave" name="clave" type="password" autocomplete="current-password" required>` +
      `${error && `<p class="error" role="alert">${error}</p>`}<button>Entrar</button></form>`,
    estado,
  );

function seccion(titulo: string, p: ResumenCelular['hoy'], anterior: string): string {
  const comparacion = p.variacion
    ? `<p class="gris">${Math.abs(p.variacion)}% ${p.variacion > 0 ? 'más' : 'menos'} que ${anterior} a esta altura</p>`
    : '';
  return (
    `<section><h2>${titulo}</h2><div class="dos"><p class="gris">Ventas con IVA<b style="color:#1f2937">${money(p.ventas)}</b></p>` +
    `<p class="gris">Ganancia sin IVA<b style="color:#1f2937">${money(p.ganancia)}</b></p></div>` +
    `<p class="gris">${p.cantidad === 1 ? '1 venta' : `${p.cantidad} ventas`}</p>${comparacion}</section>`
  );
}

function barras(dias: ResumenCelular['dias']): string {
  const maximo = Math.max(...dias.map((d) => d.ventas), 1);
  const rectangulos = dias.map((d, i) => {
    const alto = (Math.max(d.ventas, 0) / maximo) * 100;
    return `<rect x="${i * 10 + 1}" y="${100 - alto}" width="8" height="${alto}"/>`;
  });
  return (
    `<svg viewBox="0 0 ${dias.length * 10} 100" preserveAspectRatio="none" role="img" ` +
    `aria-label="Ventas por día. La más alta fue de ${money(maximo)}">${rectangulos.join('')}</svg>`
  );
}

function mostrar(r: ResumenCelular, ahora: number): Response {
  const ultimo = r.dias.at(-1)!.fecha;
  const hoy = fechaChile(ahora);
  // Con el computador apagado desde ayer, sus cifras no son las de hoy.
  const tituloDia = ultimo === hoy ? 'Hoy' : dia(ultimo, { weekday: 'long', day: 'numeric', month: 'long' });
  const tituloMes = ultimo.slice(0, 7) === hoy.slice(0, 7) ? 'Este mes' : dia(ultimo, { month: 'long', year: 'numeric' });
  const actualizado = new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(r.actualizado));
  const filas = r.dias
    .slice(-7)
    .reverse()
    .map((d) => `<tr><td>${dia(d.fecha, { weekday: 'short', day: 'numeric' })}</td><td>${money(d.ventas)}</td><td>${money(d.ganancia)}</td></tr>`);

  return responder(
    `<h1>Ferretería</h1><p class="gris">Cifras del ${actualizado}</p>` +
      seccion(tituloDia, r.hoy, 'el mismo día de la semana anterior') +
      seccion(tituloMes, r.mes, 'el mes anterior') +
      `<section><h2>Ventas de los últimos ${r.dias.length} días</h2>${barras(r.dias)}` +
      `<table><tr><th>Día</th><th>Ventas</th><th>Ganancia</th></tr>${filas.join('')}</table></section>` +
      (r.bajoStock > 0
        ? `<section><h2>Por reponer</h2><p>${r.bajoStock === 1 ? '1 producto' : `${r.bajoStock} productos`} bajo su mínimo</p></section>`
        : ''),
  );
}

// Deja de leer apenas se pasa del máximo, y ahí responde null.
async function leerHasta(req: Request, maximo: number): Promise<string | null> {
  const lector = req.body?.getReader();
  const decodificador = new TextDecoder();
  let texto = '';
  let bytes = 0;
  while (lector) {
    const { done, value } = await lector.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maximo) {
      await lector.cancel();
      return null;
    }
    texto += decodificador.decode(value, { stream: true });
  }
  return texto + decodificador.decode();
}

// Un solo objeto guarda el último resumen.
export class Resumen {
  private almacen: Almacen;
  private env: Secretos;

  constructor(estado: { storage: Almacen }, env: Secretos) {
    this.almacen = estado.storage;
    this.env = env;
  }

  async fetch(req: Request): Promise<Response> {
    const { CLAVE_DUENO: dueno, CLAVE_ENVIO: envio } = this.env;
    if (!dueno || !envio) return responder('<h1>Falta configurar las claves</h1>', 503);

    // Cambiar cualquiera de las dos claves cierra todas las entradas abiertas.
    const secreto = `${envio}\n${dueno}`;
    const pedido = `${req.method} ${new URL(req.url).pathname}`;
    if (pedido === 'PUT /resumen') return this.recibir(req, envio);
    if (pedido === 'POST /entrar') return this.entrar(req, dueno, secreto);
    if (pedido !== 'GET /') return responder('<h1>No existe</h1>', 404);

    if (!(await this.tieneEntrada(req, secreto))) return ingreso();
    const resumen = await this.almacen.get<ResumenCelular>('resumen');
    return resumen
      ? mostrar(resumen, Date.now())
      : responder('<h1>Ferretería</h1><p>Todavía no llega el primer resumen. El computador lo envía cada 5 minutos.</p>');
  }

  private async recibir(req: Request, envio: string): Promise<Response> {
    if (!(await iguales(req.headers.get('Authorization') ?? '', `Bearer ${envio}`, envio))) {
      return new Response(null, { status: 401 });
    }
    const texto = await req.text();
    let resumen: unknown;
    try {
      resumen = JSON.parse(texto);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (texto.length > MAX_BYTES || !esResumen(resumen)) return new Response(null, { status: 400 });
    await this.almacen.put('resumen', resumen);
    return new Response(null, { status: 204 });
  }

  private async entrar(req: Request, dueno: string, secreto: string): Promise<Response> {
    const texto = await leerHasta(req, MAX_INGRESO);
    if (texto === null) return ingreso('La clave no es correcta.', 413);
    // Sin contar los intentos: la clave la crea el sistema con 16 letras al azar, imposible de
    // adivinar, y con un tope cualquiera podría dejar afuera al dueño.
    const clave = new URLSearchParams(texto).get('clave')?.trim() ?? '';
    if (!(await iguales(clave, dueno, secreto))) return ingreso('La clave no es correcta.', 401);

    const vence = String(Date.now() + DURACION);
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/',
        'Cache-Control': 'no-store',
        'Set-Cookie': `entrada=${vence}.${await firmar(vence, secreto)}; Path=/; Max-Age=${DURACION / 1000}; HttpOnly; Secure; SameSite=Strict`,
      },
    });
  }

  private async tieneEntrada(req: Request, secreto: string): Promise<boolean> {
    const [, vence, firma] = /(?:^|;\s*)entrada=(\d+)\.([0-9a-f]+)/.exec(req.headers.get('Cookie') ?? '') ?? [];
    return !!vence && Number(vence) > Date.now() && iguales(firma, await firmar(vence, secreto), secreto);
  }
}

export default {
  fetch: (req: Request, env: Env): Promise<Response> => env.RESUMEN.get(env.RESUMEN.idFromName('ferreteria')).fetch(req),
};
