-- Migración: vender por metro, kilo o litro, con hasta 3 decimales.

-- Los productos que ya existen quedan por unidad, como hasta ahora.
alter table productos
  add column if not exists unidad text not null default 'unidad'
  check (unidad in ('unidad', 'metro', 'kilo', 'litro'));

alter table productos
  alter column stock type numeric(12, 3),
  alter column stock_minimo type numeric(12, 3);
alter table detalle_ventas alter column cantidad type numeric(12, 3);
alter table detalle_compras alter column cantidad type numeric(12, 3);
alter table ajustes_stock
  alter column stock_anterior type numeric(12, 3),
  alter column stock_nuevo type numeric(12, 3);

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
  v_cantidad numeric;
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
    v_cantidad := (v_item->>'cantidad')::numeric;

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

    if v_producto.unidad = 'unidad' and v_cantidad <> trunc(v_cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
    end if;

    if v_producto.stock < v_cantidad then
      raise exception 'Stock insuficiente para %', v_producto.nombre;
    end if;

    -- El precio sale siempre de productos, nunca de lo que envía el navegador.
    v_precio_unitario := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    -- Cada línea se redondea al peso, igual que en la pantalla de venta.
    v_subtotal := v_subtotal + round(v_cantidad * v_precio_unitario);
  end loop;

  if p_descuento_tipo = 'percent' then
    v_descuento_monto := round(v_subtotal * least(p_descuento_valor, 100) / 100);
  elsif p_descuento_tipo = 'fixed' then
    v_descuento_monto := least(round(p_descuento_valor), v_subtotal);
  end if;

  v_total := greatest(v_subtotal - v_descuento_monto, 0);

  if p_total_esperado is not null and p_total_esperado <> v_total then
    raise exception 'Los precios cambiaron. Revisa el total antes de cobrar';
  end if;

  if p_medio_pago = 'fiado' and v_total = 0 then
    raise exception 'No hay nada que fiar: el total es cero';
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
    v_cantidad := (v_item->>'cantidad')::numeric;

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
      round(v_cantidad * v_precio_unitario)
    );
  end loop;

  if p_medio_pago = 'fiado' then
    insert into fiados (venta_id, cliente_id, saldo_pendiente)
    values (v_venta_id, p_cliente_id, v_total);
  end if;

  return v_venta_id;
end;
$$ language plpgsql;

alter function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text) set search_path = public;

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
  v_producto productos%rowtype;
  v_producto_id uuid;
  v_cantidad numeric;
  v_costo numeric(12, 2);
  v_total_linea numeric;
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
    v_cantidad := (v_item->>'cantidad')::numeric;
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
    where id = v_producto_id
    returning * into v_producto;

    if not found then
      raise exception 'Producto no encontrado: %', v_item->>'producto_id';
    end if;

    if v_producto.unidad = 'unidad' and v_cantidad <> trunc(v_cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
    end if;

    v_total_linea := round(v_cantidad * v_costo, 2);

    insert into detalle_compras (compra_id, producto_id, cantidad, costo_unitario, total)
    values (v_compra_id, v_producto_id, v_cantidad, v_costo, v_total_linea);

    if v_costo > 0 then
      insert into historial_precios_compra (producto_id, proveedor_id, precio_compra, fecha)
      values (v_producto_id, p_proveedor_id, v_costo, v_fecha);
    end if;

    v_total := v_total + v_total_linea;
  end loop;

  update compras set total = v_total where id = v_compra_id;

  return v_compra_id;
end;
$$ language plpgsql;

alter function registrar_ingreso(uuid, jsonb, date, text, text) set search_path = public;

-- Con otros tipos de parámetro sería otra función: la anterior seguiría existiendo.
drop function if exists ajustar_stock(uuid, integer, integer, text, uuid, text);

create or replace function ajustar_stock(
  p_producto_id uuid,
  p_stock_visto numeric,
  p_stock_contado numeric,
  p_motivo text,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_producto productos%rowtype;
  v_ajuste_id uuid;
begin
  if p_stock_contado is null or p_stock_contado < 0 then
    raise exception 'El stock contado no puede ser negativo';
  end if;

  if nullif(trim(p_motivo), '') is null then
    raise exception 'El motivo es obligatorio';
  end if;

  select * into v_producto
  from productos
  where id = p_producto_id
  for update;

  if not found then
    raise exception 'Producto no encontrado';
  end if;

  if v_producto.stock is distinct from p_stock_visto then
    raise exception 'El stock cambió a % mientras ajustabas. Vuelve a contar', trim_scale(v_producto.stock);
  end if;

  if v_producto.unidad = 'unidad' and p_stock_contado <> trunc(p_stock_contado) then
    raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
  end if;

  update productos
  set stock = p_stock_contado
  where id = p_producto_id;

  insert into ajustes_stock (
    producto_id, stock_anterior, stock_nuevo, motivo, usuario_id, usuario_nombre
  )
  values (
    p_producto_id, v_producto.stock, p_stock_contado, trim(p_motivo), p_usuario_id, p_usuario_nombre
  )
  returning id into v_ajuste_id;

  return v_ajuste_id;
end;
$$ language plpgsql;

alter function ajustar_stock(uuid, numeric, numeric, text, uuid, text) set search_path = public;

revoke execute on function ajustar_stock(uuid, numeric, numeric, text, uuid, text) from public;
