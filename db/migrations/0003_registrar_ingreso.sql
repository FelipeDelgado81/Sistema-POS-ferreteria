-- Migración: RPC registrar_ingreso.
-- Registra una compra con uno o más productos en una sola transacción: guarda
-- compras y detalle_compras, suma stock, actualiza el precio de compra y deja
-- el historial de precios. Si algo falla, no se guarda nada.
-- costo_unitario es neto (sin IVA). Con costo 0 se conserva el precio anterior.
-- Aplicar sobre una base ya inicializada con schema.sql.

create or replace function registrar_ingreso(
  p_proveedor_id uuid,
  p_items jsonb,
  p_fecha date default null,
  p_numero_documento text default null,
  p_notas text default null
)
returns uuid as $$
declare
  v_item jsonb;
  v_producto_id uuid;
  v_cantidad integer;
  v_costo numeric(12, 2);
  v_total numeric := 0;
  v_fecha timestamptz := now();
  v_compra_id uuid;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'El ingreso no contiene productos';
  end if;

  perform 1 from proveedores where id = p_proveedor_id;
  if not found then
    raise exception 'Proveedor no encontrado';
  end if;

  -- Una fecha distinta de hoy se guarda al mediodía de Chile, para que no
  -- cambie de día al convertirla desde o hacia UTC.
  if p_fecha <> (now() at time zone 'America/Santiago')::date then
    v_fecha := (p_fecha + time '12:00') at time zone 'America/Santiago';
  end if;

  -- Bloquea los productos siempre en el mismo orden, para que dos ingresos
  -- simultáneos no se queden esperando entre sí.
  perform 1
  from productos
  where id in (
    select (item->>'producto_id')::uuid from jsonb_array_elements(p_items) as item
  )
  order by id
  for update;

  insert into compras (proveedor_id, fecha, numero_documento, notas)
  values (
    p_proveedor_id,
    v_fecha,
    nullif(trim(p_numero_documento), ''),
    nullif(trim(p_notas), '')
  )
  returning id into v_compra_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::integer;
    v_costo := (v_item->>'costo_unitario')::numeric;

    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor a cero';
    end if;

    if v_costo is null or v_costo < 0 then
      raise exception 'El costo unitario no puede ser negativo';
    end if;

    update productos
    set stock = stock + v_cantidad,
        precio_compra = case when v_costo > 0 then v_costo else precio_compra end
    where id = v_producto_id;

    if not found then
      raise exception 'Producto no encontrado: %', v_item->>'producto_id';
    end if;

    insert into detalle_compras (compra_id, producto_id, cantidad, costo_unitario, total)
    values (v_compra_id, v_producto_id, v_cantidad, v_costo, v_cantidad * v_costo);

    if v_costo > 0 then
      insert into historial_precios_compra (producto_id, proveedor_id, precio_compra, fecha)
      values (v_producto_id, p_proveedor_id, v_costo, v_fecha);
    end if;

    v_total := v_total + v_cantidad * v_costo;
  end loop;

  update compras set total = v_total where id = v_compra_id;

  return v_compra_id;
end;
$$ language plpgsql;

alter function registrar_ingreso(uuid, jsonb, date, text, text) set search_path = public;

-- PostgreSQL permite ejecutar funciones nuevas a PUBLIC (todos los roles), por
-- eso no basta con revocar a anon y authenticated.
revoke execute on function registrar_ingreso(uuid, jsonb, date, text, text) from public, anon, authenticated;
grant execute on function registrar_ingreso(uuid, jsonb, date, text, text) to service_role;
