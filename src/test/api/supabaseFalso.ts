// Reemplaza el cliente de Supabase en las pruebas de la API. Express, la
// autenticación, los permisos y la validación son los reales.
import { vi } from 'vitest';

type Llamada = [metodo: string, ...args: unknown[]];
type Responder = (llamadas: Llamada[]) => unknown;

export const rpc = vi.fn();
const getUser = vi.fn();
const responder = new Map<string, Responder>();
export const consultas: { tabla: string; llamadas: Llamada[] }[] = [];

export function responderTabla(tabla: string, fn: Responder) {
  responder.set(tabla, fn);
}

export function usarRol(role?: string) {
  getUser.mockResolvedValue({
    data: {
      user: {
        id: '11111111-1111-1111-1111-111111111111',
        email: 'ana@prueba.cl',
        app_metadata: role ? { role } : {},
        user_metadata: { name: 'Ana' },
      },
    },
    error: null,
  });
}

export function reiniciar() {
  vi.stubEnv('SUPABASE_URL', 'http://localhost');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'clave-de-prueba');
  rpc.mockReset().mockResolvedValue({ data: 'id-1', error: null });
  responder.clear();
  consultas.length = 0;
  usarRol('admin');
}

function from(tabla: string) {
  const consulta = { tabla, llamadas: [] as Llamada[] };
  consultas.push(consulta);
  const builder: object = new Proxy(
    {},
    {
      get(_t, metodo: string) {
        if (metodo === 'then') {
          const data = responder.get(tabla)?.(consulta.llamadas) ?? [];
          const promesa = Promise.resolve({ data, error: null, count: 0 });
          return promesa.then.bind(promesa);
        }
        return (...args: unknown[]) => {
          consulta.llamadas.push([metodo, ...args]);
          return builder;
        };
      },
    },
  );
  return builder;
}

export const createClient = () => ({ rpc, from, auth: { getUser } });
