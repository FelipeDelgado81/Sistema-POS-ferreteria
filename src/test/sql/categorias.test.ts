// @vitest-environment node
import { expect, it } from 'vitest';
import { crearBase, leerMigraciones } from './db';

const NOMBRES = ['Construcción', 'Eléctrico', 'Herramientas', 'Pintura', 'Plomería'];

it('al migrar une las categorías sin tilde con las del formulario, sin perder productos', async () => {
  const base = await crearBase('src/test/sql/esquema-0002.sql');
  // El formulario ya había creado la versión con tilde.
  await base.db.exec(`
    insert into categorias (nombre) values ('Eléctrico');
    insert into productos (codigo_barra, nombre, categoria_id)
      select nombre, nombre, id from categorias where nombre in ('Electrico', 'Eléctrico', 'Plomeria');
  `);
  for (const migracion of leerMigraciones()) await base.db.exec(migracion);

  const categorias = await base.filas<{ nombre: string }>('select nombre from categorias');
  expect(categorias.map((c) => c.nombre).sort()).toEqual([...NOMBRES].sort());
  const productos = await base.filas<{ categoria: string }>(
    'select c.nombre as categoria from productos p join categorias c on c.id = p.categoria_id',
  );
  expect(productos.map((p) => p.categoria).sort()).toEqual(['Eléctrico', 'Eléctrico', 'Plomería'].sort());
  await base.db.close();
}, 30000);
