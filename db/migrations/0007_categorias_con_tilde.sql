-- Migración: categorías con tilde, igual que en el formulario de productos.
-- Si ya existen las dos versiones, mueve los productos y borra la repetida.

do $$
declare
  v_par record;
  v_correcta uuid;
begin
  for v_par in
    select * from (values
      ('Construccion', 'Construcción'),
      ('Electrico', 'Eléctrico'),
      ('Plomeria', 'Plomería')
    ) as pares(sin_tilde, con_tilde)
  loop
    select id into v_correcta from categorias where nombre = v_par.con_tilde;

    if v_correcta is null then
      update categorias set nombre = v_par.con_tilde where nombre = v_par.sin_tilde;
    else
      update productos
      set categoria_id = v_correcta
      where categoria_id in (select id from categorias where nombre = v_par.sin_tilde);

      delete from categorias where nombre = v_par.sin_tilde;
    end if;
  end loop;
end $$;
