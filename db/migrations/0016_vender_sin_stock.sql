-- Migración: vender algo que está en el estante aunque no figure en el stock, y dejar
-- anotado qué productos hay que contar.

-- El stock queda negativo: así, al registrar después la factura que faltaba, cuadra solo.
alter table productos drop constraint if exists productos_stock_check;

alter table detalle_ventas
  add column if not exists sin_stock numeric(12, 3) not null default 0;

create index if not exists idx_detalle_ventas_sin_stock on detalle_ventas(producto_id) where sin_stock > 0;

-- Productos vendidos sin stock que nadie ha contado desde entonces.
create or replace function productos_por_contar()
returns table (producto_id uuid, cantidad numeric, desde timestamptz) as $$
  select d.producto_id, sum(d.sin_stock) as cantidad, min(v.fecha) as desde
  from detalle_ventas d
  join ventas v on v.id = d.venta_id
  where d.sin_stock > 0
    and v.estado = 'completada'
    and d.cantidad_devuelta < d.cantidad
    and v.fecha > coalesce((select max(a.created_at) from ajustes_stock a where a.producto_id = d.producto_id), '-infinity')
  group by d.producto_id;
$$ language sql stable;

alter function productos_por_contar() set search_path = public;
revoke execute on function productos_por_contar() from public;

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
  p_usuario_nombre text default null,
  p_monto_tarjeta numeric default null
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
  v_en_efectivo numeric := 0;
  v_efectivo numeric := 0;
  v_vuelto numeric := null;
  v_sin_stock numeric;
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

    -- El precio sale siempre de productos, nunca de lo que envía el navegador.
    v_precio_unitario := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    -- Un precio en cero es un dato que falta, no un regalo.
    if v_precio_unitario <= 0 then
      raise exception '"%" no tiene precio %', v_producto.nombre, p_tipo_precio;
    end if;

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

  -- Solo se redondea lo que se paga en efectivo.
  if p_medio_pago in ('efectivo', 'mixto') then
    v_en_efectivo := v_total - case when p_medio_pago = 'mixto' then coalesce(p_monto_tarjeta, 0) else 0 end;
    v_efectivo := redondear_efectivo(v_en_efectivo);

    if p_medio_pago = 'mixto'
      and (p_monto_tarjeta is null or p_monto_tarjeta <= 0 or p_monto_tarjeta <> trunc(p_monto_tarjeta) or v_efectivo <= 0)
    then
      raise exception 'El pago mixto necesita una parte con tarjeta y otra en efectivo';
    end if;

    if p_monto_recibido < v_efectivo then
      raise exception 'El efectivo recibido no alcanza';
    end if;

    v_vuelto := p_monto_recibido - v_efectivo;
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
    usuario_nombre,
    monto_tarjeta,
    redondeo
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
    p_usuario_nombre,
    case when p_medio_pago = 'mixto' then p_monto_tarjeta else 0 end,
    v_efectivo - v_en_efectivo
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

    -- Lo que falta en el stock se vende solo si quien atiende confirmó que lo tiene.
    v_sin_stock := greatest(v_cantidad - greatest(v_producto.stock, 0), 0);
    if v_sin_stock > 0 and not coalesce((v_item->>'sin_stock')::boolean, false) then
      raise exception 'Stock insuficiente para %', v_producto.nombre;
    end if;

    update productos
    set stock = stock - v_cantidad
    where id = v_producto.id;

    insert into detalle_ventas (
      venta_id,
      producto_id,
      cantidad,
      precio_unitario,
      precio_compra_unitario,
      total,
      sin_stock
    )
    values (
      v_venta_id,
      v_producto.id,
      v_cantidad,
      v_precio_unitario,
      v_producto.precio_compra,
      round(v_cantidad * v_precio_unitario),
      v_sin_stock
    );
  end loop;

  if p_medio_pago = 'fiado' then
    insert into fiados (venta_id, cliente_id, saldo_pendiente)
    values (v_venta_id, p_cliente_id, v_total);
  end if;

  return v_venta_id;
end;
$$ language plpgsql;

alter function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric) set search_path = public;
revoke execute on function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric) from public;
