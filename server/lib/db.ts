import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { getRequiredEnv } from './env';
import { createHttpError } from './http';

let pool: pg.Pool | undefined;

function getPool(): pg.Pool {
  if (pool) return pool;

  pool = new pg.Pool({ connectionString: getRequiredEnv('DATABASE_URL'), connectionTimeoutMillis: 5000 });
  // Sin esto, si PostgreSQL se reinicia, una conexión en espera botaría la API.
  pool.on('error', (err) => console.error('Conexión perdida con PostgreSQL:', err.message));

  return pool;
}

const MENSAJES: Record<string, string> = {
  '23503': 'No se puede completar: hay otros registros relacionados',
  '23505': 'Ya existe un registro con ese código o nombre',
  clientes_rut_key: 'Ya existe un cliente con ese RUT',
  usuarios_usuario_key: 'Ya existe un usuario con ese nombre',
  caja_diaria_fecha_key: 'La caja de hoy ya fue abierta',
};

function traducirError(err: unknown) {
  const { code = '', constraint = '', message } = err as {
    code?: string;
    constraint?: string;
    message: string;
  };
  // 22 y 23: datos inválidos. P0001: `raise exception` de nuestras funciones.
  if (/^(22|23)...$/.test(code) || code === 'P0001') {
    return createHttpError(400, MENSAJES[constraint] ?? MENSAJES[code] ?? message);
  }
  console.error('Error de PostgreSQL:', code, message);
  return createHttpError(500, 'No se pudo consultar la base de datos');
}

const transaccion = new AsyncLocalStorage<pg.PoolClient>();

// Todo lo que `tarea` consulte va en una sola transacción: se guarda completo o no se guarda nada.
export async function enTransaccion<T>(tarea: () => Promise<T>): Promise<T> {
  const conexion = await getPool().connect().catch((err) => {
    throw traducirError(err);
  });
  try {
    await conexion.query('begin');
    const resultado = await transaccion.run(conexion, tarea);
    await conexion.query('commit');
    conexion.release();
    return resultado;
  } catch (err) {
    // Si tampoco se puede deshacer, la conexión está rota: se descarta.
    await conexion.query('rollback').then(() => conexion.release(), (roto) => conexion.release(roto));
    throw err;
  }
}

// Los valores van siempre en `params` ($1, $2...), nunca dentro del texto SQL.
export async function consultar<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const conexion = transaccion.getStore() ?? getPool();
  try {
    return (await conexion.query(sql, params)).rows as T[];
  } catch (err) {
    throw traducirError(err);
  }
}

// Para consultas por id: devuelve la fila o responde 404 con `noEncontrado`.
export async function consultarUna(sql: string, params: unknown[], noEncontrado: string) {
  const [fila] = await consultar(sql, params);
  if (!fila) throw createHttpError(404, noEncontrado);
  return fila;
}
