-- Migración: cotizaciones. Se guardan, se buscan y se convierten en venta.

create table if not exists cotizaciones (
  id uuid primary key default gen_random_uuid(),
  numero integer generated always as identity unique,
  cliente_id uuid references clientes(id) on delete set null,
  fecha timestamptz not null default now(),
  -- Último día en que valen los precios.
  vence date not null,
  tipo_precio text not null check (tipo_precio in ('minorista', 'mayorista')),
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  descuento_tipo text not null default 'none' check (descuento_tipo in ('none', 'percent', 'fixed')),
  descuento_valor numeric(12, 2) not null default 0 check (descuento_valor >= 0),
  descuento_monto numeric(12, 2) not null default 0 check (descuento_monto >= 0),
  total numeric(12, 2) not null check (total >= 0),
  -- La venta en que terminó. Si esa venta se anula, la cotización se puede volver a usar.
  venta_id uuid references ventas(id) on delete set null,
  usuario_id uuid,
  usuario_nombre text
);

-- Guarda el nombre y la unidad: el papel que tiene el cliente no cambia aunque cambie el producto.
create table if not exists detalle_cotizaciones (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references cotizaciones(id) on delete cascade,
  orden integer not null,
  producto_id uuid references productos(id) on delete set null,
  nombre text not null,
  unidad text not null,
  cantidad numeric(12, 3) not null check (cantidad > 0),
  precio_unitario numeric(12, 2) not null check (precio_unitario > 0),
  total numeric(12, 2) not null check (total >= 0),
  unique (cotizacion_id, producto_id)
);

create index if not exists idx_cotizaciones_cliente_id on cotizaciones(cliente_id);
create index if not exists idx_cotizaciones_venta_id on cotizaciones(venta_id);
create index if not exists idx_detalle_cotizaciones_producto_id on detalle_cotizaciones(producto_id);

-- Una cotización no mueve stock ni dinero, y no necesita la caja abierta.
create or replace function crear_cotizacion(
  p_items jsonb,
  p_tipo_precio text,
  p_vence date,
  p_descuento_tipo text default 'none',
  p_descuento_valor numeric default 0,
  p_cliente_id uuid default null,
  p_total_esperado numeric default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_item record;
  v_producto productos%rowtype;
  v_cotizacion_id uuid;
  v_precio numeric;
  v_subtotal numeric := 0;
  v_descuento_monto numeric := 0;
begin
  if p_vence < (now() at time zone 'America/Santiago')::date then
    raise exception 'La fecha de vencimiento ya pasó';
  end if;

  insert into cotizaciones (
    cliente_id, vence, tipo_precio, subtotal, descuento_tipo, descuento_valor, total, usuario_id, usuario_nombre
  )
  values (
    p_cliente_id, p_vence, p_tipo_precio, 0, p_descuento_tipo, p_descuento_valor, 0, p_usuario_id, p_usuario_nombre
  )
  returning id into v_cotizacion_id;

  for v_item in
    select (valor->>'producto_id')::uuid as producto_id, (valor->>'cantidad')::numeric as cantidad, orden
    from jsonb_array_elements(p_items) with ordinality as i(valor, orden)
  loop
    select * into v_producto
    from productos
    where id = v_item.producto_id
    and activo = true;

    if not found then
      raise exception 'Producto no encontrado: %', v_item.producto_id;
    end if;

    if v_producto.unidad = 'unidad' and v_item.cantidad <> trunc(v_item.cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
    end if;

    v_precio := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    if v_precio <= 0 then
      raise exception '"%" no tiene precio %', v_producto.nombre, p_tipo_precio;
    end if;

    insert into detalle_cotizaciones (
      cotizacion_id, orden, producto_id, nombre, unidad, cantidad, precio_unitario, total
    )
    values (
      v_cotizacion_id, v_item.orden, v_producto.id, v_producto.nombre, v_producto.unidad, v_item.cantidad,
      v_precio, round(v_item.cantidad * v_precio)
    );
    v_subtotal := v_subtotal + round(v_item.cantidad * v_precio);
  end loop;

  -- Los mismos cálculos que procesar_venta.
  if p_descuento_tipo = 'percent' then
    v_descuento_monto := round(v_subtotal * least(p_descuento_valor, 100) / 100);
  elsif p_descuento_tipo = 'fixed' then
    v_descuento_monto := least(round(p_descuento_valor), v_subtotal);
  end if;

  if p_total_esperado is not null and p_total_esperado <> v_subtotal - v_descuento_monto then
    raise exception 'Los precios cambiaron. Revisa el total antes de cotizar';
  end if;

  update cotizaciones
  set subtotal = v_subtotal,
      descuento_monto = v_descuento_monto,
      total = v_subtotal - v_descuento_monto
  where id = v_cotizacion_id;

  return v_cotizacion_id;
end;
$$ language plpgsql;

alter function crear_cotizacion(jsonb, text, date, text, numeric, uuid, numeric, uuid, text) set search_path = public;
revoke execute on function crear_cotizacion(jsonb, text, date, text, numeric, uuid, numeric, uuid, text) from public;

-- Con un parámetro más sería otra función: la anterior seguiría existiendo.
drop function if exists procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric);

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
  p_monto_tarjeta numeric default null,
  p_cotizacion_id uuid default null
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
  v_cotizacion cotizaciones%rowtype;
  v_precios_de uuid := null;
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

  if p_cotizacion_id is not null then
    -- Bloquearla impide venderla dos veces a la vez.
    select * into v_cotizacion
    from cotizaciones
    where id = p_cotizacion_id
    for update;

    if not found then
      raise exception 'Cotización no encontrada';
    end if;

    if exists (select 1 from ventas where id = v_cotizacion.venta_id and estado = 'completada') then
      raise exception 'Esta cotización ya se vendió';
    end if;

    -- Mientras no venza, se respetan los precios cotizados.
    if v_cotizacion.vence >= (now() at time zone 'America/Santiago')::date
      and v_cotizacion.tipo_precio = p_tipo_precio
    then
      v_precios_de := p_cotizacion_id;
    end if;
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

    -- El precio sale siempre de la base, nunca de lo que envía el navegador.
    v_precio_unitario := coalesce(
      (select precio_unitario from detalle_cotizaciones where cotizacion_id = v_precios_de and producto_id = v_producto.id),
      case p_tipo_precio
        when 'mayorista' then v_producto.precio_venta_mayorista
        else v_producto.precio_venta_minorista
      end
    );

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

    v_precio_unitario := coalesce(
      (select precio_unitario from detalle_cotizaciones where cotizacion_id = v_precios_de and producto_id = v_producto.id),
      case p_tipo_precio
        when 'mayorista' then v_producto.precio_venta_mayorista
        else v_producto.precio_venta_minorista
      end
    );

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

  update cotizaciones
  set venta_id = v_venta_id
  where id = p_cotizacion_id;

  return v_venta_id;
end;
$$ language plpgsql;

alter function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric, uuid) set search_path = public;
revoke execute on function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric, uuid) from public;
