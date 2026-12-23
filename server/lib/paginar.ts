import { unwrapSupabaseResult } from './supabase';

type Row = Record<string, any>;

// Supabase entrega como máximo 1.000 filas por consulta, sin avisar que faltan.
const PAGINA = 1000;

interface Consulta {
  order(columna: string): Consulta;
  range(desde: number, hasta: number): PromiseLike<{ data: any; error: { message: string } | null }>;
}

// Lee todas las filas, página por página. `crearConsulta` se llama una vez por
// página. El orden final por id evita que una fila se repita o se salte cuando
// hay empates en el orden principal.
export async function leerTodo(crearConsulta: () => unknown): Promise<Row[]> {
  const filas: Row[] = [];
  for (;;) {
    const consulta = crearConsulta() as Consulta;
    const pagina = unwrapSupabaseResult(
      await consulta.order('id').range(filas.length, filas.length + PAGINA - 1),
    ) as Row[];
    filas.push(...pagina);
    if (pagina.length < PAGINA) return filas;
  }
}
