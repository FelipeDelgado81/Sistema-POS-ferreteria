-- Migración: el efectivo se cobra redondeado a la decena, y una venta se puede pagar
-- una parte con tarjeta y otra en efectivo.

alter table ventas drop constraint if exists ventas_medio_pago_check;
alter table ventas add constraint ventas_medio_pago_check
  check (medio_pago in ('efectivo', 'tarjeta', 'transferencia', 'fiado', 'mixto'));

-- Las ventas que ya existen quedan sin redondeo: se cobraron por el total.
alter table ventas
  add column if not exists monto_tarjeta numeric(12, 2) not null default 0 check (monto_tarjeta >= 0),
  add column if not exists redondeo numeric(12, 2) not null default 0;

alter table ventas
  add column if not exists pago_efectivo numeric(12, 2) generated always as (
    case medio_pago when 'efectivo' then total + redondeo when 'mixto' then total - monto_tarjeta + redondeo else 0 end
  ) stored,
  add column if not exists pago_tarjeta numeric(12, 2) generated always as (
    case medio_pago when 'tarjeta' then total when 'mixto' then monto_tarjeta else 0 end
  ) stored;

-- Regla chilena: de 1 a 5 pesos baja a la decena, de 6 a 9 sube.
create or replace function redondear_efectivo(p_monto numeric)
returns numeric as $$
  select ceil((p_monto - 5) / 10) * 10;
$$ language sql immutable;

alter function redondear_efectivo(numeric) set search_path = public;
revoke execute on function redondear_efectivo(numeric) from public;

-- Con un parámetro más sería otra función: la anterior seguiría existiendo.
drop function if exists procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text);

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

alter function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric) set search_path = public;
revoke execute on function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric) from public;

create or replace function anular_venta(
  p_venta_id uuid,
  p_motivo text default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null,
  p_devolver_efectivo boolean default true
)
returns void as $$
declare
  v_detalle record;
  v_venta ventas%rowtype;
  v_caja_id uuid;
begin
  update ventas
  set estado = 'anulada'
  where id = p_venta_id
  and estado = 'completada'
  returning * into v_venta;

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

  -- Si la caja de esa venta sigue abierta, al anularla deja de sumar ahí. Si ya
  -- se cerró, el efectivo que se devuelve sale de la caja de hoy.
  if p_devolver_efectivo and v_venta.pago_efectivo > 0
    and not exists (
      select 1
      from caja_diaria
      where fecha = (v_venta.fecha at time zone 'America/Santiago')::date
      and estado = 'abierta'
    )
  then
    select id into v_caja_id
    from caja_diaria
    where fecha = (now() at time zone 'America/Santiago')::date
    and estado = 'abierta'
    for share;

    if v_caja_id is null then
      raise exception 'Para devolver el efectivo, la caja de hoy tiene que estar abierta';
    end if;

    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (
      v_caja_id,
      'retiro',
      v_venta.pago_efectivo,
      'Devolución de la venta #' || left(v_venta.id::text, 8),
      p_usuario_nombre
    );
  end if;
end;
$$ language plpgsql;

alter function anular_venta(uuid, text, uuid, text, boolean) set search_path = public;
revoke execute on function anular_venta(uuid, text, uuid, text, boolean) from public;

create or replace function registrar_abono(
  p_fiado_id uuid,
  p_monto numeric,
  p_notas text default null,
  p_usuario text default null,
  p_medio_pago text default 'efectivo'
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

  -- El saldo completo en efectivo se paga redondeado: los pesos sueltos no quedan como deuda.
  if p_medio_pago = 'efectivo' and p_monto = redondear_efectivo(v_fiado.saldo_pendiente) then
    v_nuevo_saldo := 0;
  elsif p_monto > v_fiado.saldo_pendiente then
    raise exception 'El abono supera el saldo pendiente';
  else
    v_nuevo_saldo := v_fiado.saldo_pendiente - p_monto;
  end if;

  -- Solo el efectivo entra a la caja: contar una transferencia la descuadraría.
  if p_medio_pago = 'efectivo' then
    select id into v_caja_id
    from caja_diaria
    where fecha = (now() at time zone 'America/Santiago')::date
    and estado = 'abierta'
    limit 1;

    if v_caja_id is null then
      raise exception 'No hay una caja abierta hoy para registrar el abono';
    end if;
  end if;

  insert into abonos_fiados (fiado_id, monto, notas, medio_pago)
  values (p_fiado_id, p_monto, nullif(trim(p_notas), ''), p_medio_pago)
  returning id into v_abono_id;

  update fiados
  set saldo_pendiente = v_nuevo_saldo,
      estado = case when v_nuevo_saldo = 0 then 'pagado' else estado end
  where id = p_fiado_id;

  if v_caja_id is not null then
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
  end if;

  return v_abono_id;
end;
$$ language plpgsql;

alter function registrar_abono(uuid, numeric, text, text, text) set search_path = public;
revoke execute on function registrar_abono(uuid, numeric, text, text, text) from public;
