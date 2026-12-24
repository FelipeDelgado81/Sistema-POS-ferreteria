// Reemplaza el cliente `pg` en las pruebas de la API por un PostgreSQL real en
// memoria, con el mismo schema.sql. Nunca se conecta a la base de .env.local.
import { crearBase } from '../sql/db';

export const base = await crearBase();

class Pool {
  on() {}
  query(sql: string, params: unknown[] = []) {
    return base.db.query(sql, params);
  }
  async connect() {
    return { query: this.query, release() {} };
  }
}

export default { Pool };
