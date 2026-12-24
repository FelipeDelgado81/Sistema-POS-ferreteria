-- La caja se puede cerrar aunque sus montos sumen mucho, y guarda quién la abrió y quién la cerró.
-- El precio y el descuento de una cotización valen solo para lo cotizado.

alter table caja_diaria
  alter column fondo_inicial type numeric(18, 2),
  alter column ventas_efectivo type numeric(18, 2),
  alter column ventas_tarjeta type numeric(18, 2),
  alter column ventas_transferencia type numeric(18, 2),
  alter column ingresos type numeric(18, 2),
  alter column retiros type numeric(18, 2),
  alter column efectivo_esperado type numeric(18, 2),
  alter column efectivo_fisico type numeric(18, 2),
  alter column diferencia type numeric(18, 2),
  add column if not exists abierta_por text,
  add column if not exists cerrada_por text;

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
  v_precio_hoy numeric;
  v_precio_cotizado numeric;
  v_cotizada numeric;
  v_linea record;
  v_lineas jsonb := '[]';
  v_subtotal numeric := 0;
  -- La parte del subtotal que estaba en la cotización.
  v_subtotal_cotizado numeric := 0;
  v_base_descuento numeric;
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
    v_precio_hoy := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    -- El precio cotizado vale hasta la cantidad cotizada. Lo demás va en otra línea, al de hoy.
    select precio_unitario, least(cantidad, v_cantidad) into v_precio_cotizado, v_cotizada
    from detalle_cotizaciones
    where cotizacion_id = v_precios_de and producto_id = v_producto.id;
    v_cotizada := coalesce(v_cotizada, 0);

    for v_linea in
      select *
      from (values (v_cotizada, v_precio_cotizado, true), (v_cantidad - v_cotizada, v_precio_hoy, false))
        as l(cantidad, precio, cotizada)
      where l.cantidad > 0
    loop
      -- Un precio en cero es un dato que falta, no un regalo.
      if v_linea.precio <= 0 then
        raise exception '"%" no tiene precio %', v_producto.nombre, p_tipo_precio;
      end if;

      -- Cada línea se redondea al peso, igual que en la pantalla de venta.
      v_subtotal := v_subtotal + round(v_linea.cantidad * v_linea.precio);
      if v_linea.cotizada then
        v_subtotal_cotizado := v_subtotal_cotizado + round(v_linea.cantidad * v_linea.precio);
      end if;
      v_lineas := v_lineas || jsonb_build_object(
        'producto_id', v_producto.id,
        'cantidad', v_linea.cantidad,
        'precio', v_linea.precio,
        'sin_stock', coalesce((v_item->>'sin_stock')::boolean, false)
      );
    end loop;
  end loop;

  -- Un total así solo puede ser un error al escribir la cantidad.
  if v_subtotal > 99999999 then
    raise exception 'El total no puede pasar de $99.999.999. Revisa las cantidades';
  end if;

  -- El descuento de la cotización es por lo cotizado, no por lo que se agregue después.
  v_base_descuento := case
    when v_precios_de is not null
      and v_cotizacion.descuento_tipo = p_descuento_tipo
      and v_cotizacion.descuento_valor = p_descuento_valor
    then v_subtotal_cotizado
    else v_subtotal
  end;

  if p_descuento_tipo = 'percent' then
    v_descuento_monto := round(v_base_descuento * least(p_descuento_valor, 100) / 100);
  elsif p_descuento_tipo = 'fixed' then
    v_descuento_monto := least(round(p_descuento_valor), v_base_descuento);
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

  for v_item in select * from jsonb_array_elements(v_lineas)
  loop
    v_cantidad := (v_item->>'cantidad')::numeric;

    select * into v_producto
    from productos
    where id = (v_item->>'producto_id')::uuid
    for update;

    -- Lo que falta en el stock se vende solo si quien atiende confirmó que lo tiene.
    v_sin_stock := greatest(v_cantidad - greatest(v_producto.stock, 0), 0);
    if v_sin_stock > 0 and not (v_item->>'sin_stock')::boolean then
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
      (v_item->>'precio')::numeric,
      v_producto.precio_compra,
      round(v_cantidad * (v_item->>'precio')::numeric),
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
