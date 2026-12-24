-- Migración: vendedor en ventas y anulaciones, y precios leídos en el servidor.
-- procesar_venta recibe el tipo de precio (minorista o mayorista) y toma el
-- valor desde productos. Las firmas cambian, así que se borran las anteriores.
-- El usuario se guarda sin clave foránea para no depender de Supabase Auth.
-- Aplicar sobre una base con las migraciones anteriores.

alter table ventas add column if not exists usuario_id uuid;
alter table ventas add column if not exists usuario_nombre text;
alter table devoluciones add column if not exists usuario_id uuid;
alter table devoluciones add column if not exists usuario_nombre text;

drop function if exists procesar_venta(jsonb, text, text, numeric, uuid, numeric);
drop function if exists anular_venta(uuid, text);

create or replace function procesar_venta(
  p_items jsonb,
  p_medio_pago text,
  p_tipo_precio text default 'minorista',
  p_descuento_tipo text default 'none',
  p_descuento_valor numeric default 0,
  p_cliente_id uuid default null,
  p_monto_recibido numeric default null,
  p_total_esperado numeric default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_item jsonb;
  v_producto productos%rowtype;
  v_venta_id uuid;
  v_cantidad integer;
  v_precio_unitario numeric;
  v_subtotal numeric := 0;
  v_descuento_monto numeric := 0;
  v_total numeric := 0;
  v_vuelto numeric := null;
begin
  if jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no contiene productos';
  end if;

  if p_tipo_precio is null or p_tipo_precio not in ('minorista', 'mayorista') then
    raise exception 'Tipo de precio inválido';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_cantidad := (v_item->>'cantidad')::integer;

    select * into v_producto
    from productos
    where id = (v_item->>'producto_id')::uuid
    and activo = true
    for update;

    if not found then
      raise exception 'Producto no encontrado: %', v_item->>'producto_id';
    end if;

    if v_cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor a cero';
    end if;

    if v_producto.stock < v_cantidad then
      raise exception 'Stock insuficiente para %', v_producto.nombre;
    end if;

    -- El precio sale siempre de productos, nunca de lo que envía el navegador.
    v_precio_unitario := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    v_subtotal := v_subtotal + (v_cantidad * v_precio_unitario);
  end loop;

  if p_descuento_tipo = 'percent' then
    v_descuento_monto := round(v_subtotal * least(p_descuento_valor, 100) / 100);
  elsif p_descuento_tipo = 'fixed' then
    v_descuento_monto := least(p_descuento_valor, v_subtotal);
  end if;

  v_total := greatest(v_subtotal - v_descuento_monto, 0);

  if p_total_esperado is not null and p_total_esperado <> v_total then
    raise exception 'Los precios cambiaron. Revisa el total antes de cobrar';
  end if;

  if p_medio_pago = 'efectivo' and p_monto_recibido is not null then
    v_vuelto := greatest(p_monto_recibido - v_total, 0);
  end if;

  insert into ventas (
    cliente_id,
    subtotal,
    descuento_tipo,
    descuento_valor,
    descuento_monto,
    total,
    medio_pago,
    monto_recibido,
    vuelto,
    usuario_id,
    usuario_nombre
  )
  values (
    p_cliente_id,
    v_subtotal,
    p_descuento_tipo,
    p_descuento_valor,
    v_descuento_monto,
    v_total,
    p_medio_pago,
    p_monto_recibido,
    v_vuelto,
    p_usuario_id,
    p_usuario_nombre
  )
  returning id into v_venta_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_cantidad := (v_item->>'cantidad')::integer;

    select * into v_producto
    from productos
    where id = (v_item->>'producto_id')::uuid
    for update;

    v_precio_unitario := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    update productos
    set stock = stock - v_cantidad
    where id = v_producto.id;

    insert into detalle_ventas (
      venta_id,
      producto_id,
      cantidad,
      precio_unitario,
      precio_compra_unitario,
      total
    )
    values (
      v_venta_id,
      v_producto.id,
      v_cantidad,
      v_precio_unitario,
      v_producto.precio_compra,
      v_cantidad * v_precio_unitario
    );
  end loop;

  if p_medio_pago = 'fiado' and p_cliente_id is not null then
    insert into fiados (venta_id, cliente_id, saldo_pendiente)
    values (v_venta_id, p_cliente_id, v_total);
  end if;

  return v_venta_id;
end;
$$ language plpgsql;

alter function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text) set search_path = public;

create or replace function anular_venta(
  p_venta_id uuid,
  p_motivo text default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns void as $$
declare
  v_detalle record;
begin
  update ventas
  set estado = 'anulada'
  where id = p_venta_id
  and estado = 'completada';

  if not found then
    raise exception 'Venta no encontrada o ya anulada';
  end if;

  -- Bloquea la deuda antes de mirar los abonos, para que no entre uno a la vez.
  perform 1 from fiados where venta_id = p_venta_id for update;

  if exists (
    select 1
    from abonos_fiados
    join fiados on fiados.id = abonos_fiados.fiado_id
    where fiados.venta_id = p_venta_id
  ) then
    raise exception 'La venta tiene abonos registrados y no se puede anular';
  end if;

  update fiados
  set estado = 'anulado',
      saldo_pendiente = 0
  where venta_id = p_venta_id;

  for v_detalle in
    select producto_id, cantidad
    from detalle_ventas
    where venta_id = p_venta_id
  loop
    update productos
    set stock = stock + v_detalle.cantidad
    where id = v_detalle.producto_id;
  end loop;

  insert into devoluciones (venta_id, motivo, usuario_id, usuario_nombre)
  values (p_venta_id, p_motivo, p_usuario_id, p_usuario_nombre);
end;
$$ language plpgsql;

alter function anular_venta(uuid, text, uuid, text) set search_path = public;

revoke execute on function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text) from public, anon, authenticated;
revoke execute on function anular_venta(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text) to service_role;
grant execute on function anular_venta(uuid, text, uuid, text) to service_role;
