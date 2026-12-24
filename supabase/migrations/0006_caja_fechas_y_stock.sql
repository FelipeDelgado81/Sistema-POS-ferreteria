-- Migración: reglas de caja, fechas de Chile y ajustes de stock.
-- * No se vende sin caja abierta, ni fiado sin cliente.
-- * El día de la caja se calcula en America/Santiago, no en UTC.
-- * ajustar_stock corrige el stock dejando registro del motivo y del usuario.
-- Aplicar sobre una base con las migraciones anteriores.

alter table caja_diaria alter column fecha set default (now() at time zone 'America/Santiago')::date;

create table if not exists ajustes_stock (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references productos(id) on delete cascade,
  stock_anterior integer not null,
  stock_nuevo integer not null check (stock_nuevo >= 0),
  motivo text not null,
  usuario_id uuid,
  usuario_nombre text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ajustes_stock_producto_id on ajustes_stock(producto_id);

alter table ajustes_stock enable row level security;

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

  if p_medio_pago = 'fiado' and p_cliente_id is null then
    raise exception 'Una venta fiada necesita un cliente';
  end if;

  -- Bloquear la fila impide que la caja se cierre a mitad de una venta.
  perform 1
  from caja_diaria
  where fecha = (now() at time zone 'America/Santiago')::date
  and estado = 'abierta'
  for share;

  if not found then
    raise exception 'No hay una caja abierta hoy. Abre la caja antes de vender';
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

  if p_medio_pago = 'fiado' then
    insert into fiados (venta_id, cliente_id, saldo_pendiente)
    values (v_venta_id, p_cliente_id, v_total);
  end if;

  return v_venta_id;
end;
$$ language plpgsql;

create or replace function registrar_abono(
  p_fiado_id uuid,
  p_monto numeric,
  p_notas text default null,
  p_usuario text default null
)
returns uuid as $$
declare
  v_fiado fiados%rowtype;
  v_caja_id uuid;
  v_abono_id uuid;
  v_nuevo_saldo numeric;
  v_cliente_nombre text;
begin
  if p_monto is null or p_monto <= 0 then
    raise exception 'El monto del abono debe ser mayor a cero';
  end if;

  select * into v_fiado
  from fiados
  where id = p_fiado_id
  for update;

  if not found then
    raise exception 'Fiado no encontrado';
  end if;

  if v_fiado.estado <> 'pendiente' then
    raise exception 'El fiado no está pendiente';
  end if;

  if p_monto > v_fiado.saldo_pendiente then
    raise exception 'El abono supera el saldo pendiente';
  end if;

  select id into v_caja_id
  from caja_diaria
  where fecha = (now() at time zone 'America/Santiago')::date
  and estado = 'abierta'
  limit 1;

  if v_caja_id is null then
    raise exception 'No hay una caja abierta hoy para registrar el abono';
  end if;

  insert into abonos_fiados (fiado_id, monto, notas)
  values (p_fiado_id, p_monto, nullif(trim(p_notas), ''))
  returning id into v_abono_id;

  v_nuevo_saldo := v_fiado.saldo_pendiente - p_monto;

  update fiados
  set saldo_pendiente = v_nuevo_saldo,
      estado = case when v_nuevo_saldo = 0 then 'pagado' else estado end
  where id = p_fiado_id;

  select razon_social into v_cliente_nombre
  from clientes
  where id = v_fiado.cliente_id;

  insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
  values (
    v_caja_id,
    'ingreso',
    p_monto,
    'Abono fiado - ' || coalesce(v_cliente_nombre, 'Cliente'),
    p_usuario
  );

  return v_abono_id;
end;
$$ language plpgsql;

-- create or replace conserva los permisos, pero borra el search_path fijado.
alter function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text) set search_path = public;
alter function registrar_abono(uuid, numeric, text, text) set search_path = public;

create or replace function ajustar_stock(
  p_producto_id uuid,
  p_stock_visto integer,
  p_stock_contado integer,
  p_motivo text,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_stock integer;
  v_ajuste_id uuid;
begin
  if p_stock_contado is null or p_stock_contado < 0 then
    raise exception 'El stock contado no puede ser negativo';
  end if;

  if nullif(trim(p_motivo), '') is null then
    raise exception 'El motivo es obligatorio';
  end if;

  select stock into v_stock
  from productos
  where id = p_producto_id
  for update;

  if not found then
    raise exception 'Producto no encontrado';
  end if;

  if v_stock is distinct from p_stock_visto then
    raise exception 'El stock cambió a % mientras ajustabas. Vuelve a contar', v_stock;
  end if;

  update productos
  set stock = p_stock_contado
  where id = p_producto_id;

  insert into ajustes_stock (
    producto_id, stock_anterior, stock_nuevo, motivo, usuario_id, usuario_nombre
  )
  values (
    p_producto_id, v_stock, p_stock_contado, trim(p_motivo), p_usuario_id, p_usuario_nombre
  )
  returning id into v_ajuste_id;

  return v_ajuste_id;
end;
$$ language plpgsql;

alter function ajustar_stock(uuid, integer, integer, text, uuid, text) set search_path = public;

revoke execute on function ajustar_stock(uuid, integer, integer, text, uuid, text) from public, anon, authenticated;
grant execute on function ajustar_stock(uuid, integer, integer, text, uuid, text) to service_role;
