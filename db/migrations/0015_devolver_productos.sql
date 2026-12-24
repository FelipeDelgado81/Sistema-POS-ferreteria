-- Migración: devolver algunos productos de una venta, sin anularla completa.

alter table ventas
  -- Suma de lo devuelto, ya con el descuento que le toca. Lo vendido de verdad es total - devuelto.
  add column if not exists devuelto numeric(12, 2) not null default 0;

alter table detalle_ventas
  add column if not exists cantidad_devuelta numeric(12, 3) not null default 0,
  add column if not exists total_devuelto numeric(12, 2) not null default 0,
  drop constraint if exists detalle_ventas_check,
  add constraint detalle_ventas_check check (cantidad_devuelta between 0 and cantidad);

-- Al devolver productos: monto = lo que se descuenta de la deuda + lo que vuelve por
-- tarjeta o transferencia + el efectivo, antes de redondearlo. Al anular quedan en cero.
alter table devoluciones
  add column if not exists monto numeric(12, 2) not null default 0,
  add column if not exists monto_efectivo numeric(12, 2) not null default 0,
  add column if not exists monto_otro numeric(12, 2) not null default 0,
  add column if not exists medio_otro text check (medio_otro in ('tarjeta', 'transferencia')),
  add column if not exists monto_deuda numeric(12, 2) not null default 0;

create table if not exists detalle_devoluciones (
  id uuid primary key default gen_random_uuid(),
  devolucion_id uuid not null references devoluciones(id) on delete cascade,
  detalle_venta_id uuid not null references detalle_ventas(id) on delete cascade,
  cantidad numeric(12, 3) not null check (cantidad > 0),
  total numeric(12, 2) not null check (total >= 0)
);

create index if not exists idx_detalle_devoluciones_devolucion_id on detalle_devoluciones(devolucion_id);
alter table detalle_devoluciones enable row level security;

-- Si se devuelve a la tarjeta más de lo que se vendió ese día, el neto es negativo.
alter table caja_diaria
  drop constraint if exists caja_diaria_ventas_tarjeta_check,
  drop constraint if exists caja_diaria_ventas_transferencia_check;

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

  if exists (select 1 from devoluciones where venta_id = p_venta_id) then
    raise exception 'La venta ya tiene devoluciones: devuelve los productos que quedan';
  end if;

  -- Bloquea la deuda antes de mirar los abonos, para que no entre uno a la vez.
  perform 1 from fiados where venta_id = p_venta_id for update;

  if exists (
    select 1
    from abonos_fiados
    join fiados on fiados.id = abonos_fiados.fiado_id
    where fiados.venta_id = p_venta_id
  ) then
    raise exception 'La venta tiene abonos registrados: usa «Devolver productos»';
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

-- Cuánto se devuelve y por dónde, sin guardar nada. La usan la pantalla, para mostrarlo
-- antes de confirmar, y `devolver_productos`. Calcula sobre lo acumulado de la venta:
-- así, al devolverla por partes, la suma es justo lo que se pagó.
create or replace function calcular_devolucion(
  p_venta_id uuid,
  p_items jsonb,
  p_medio text default 'efectivo',
  out monto numeric,
  out efectivo numeric,
  out otro numeric,
  out deuda numeric
)
as $$
declare
  v_venta ventas%rowtype;
  v_item record;
  v_fiado_id uuid;
  v_saldo numeric;
  v_bruto numeric;
  v_pagado_otro numeric;
  v_previo record;
begin
  select * into v_venta from ventas where id = p_venta_id and estado = 'completada';
  if not found then
    raise exception 'Venta no encontrada o ya anulada';
  end if;

  select coalesce(sum(total_devuelto), 0) into v_bruto from detalle_ventas where venta_id = p_venta_id;

  for v_item in
    select i.cantidad, d.id, d.cantidad as vendida, d.cantidad_devuelta, d.total, d.total_devuelto, p.nombre, p.unidad
    from (
      select (e->>'detalle_id')::uuid as detalle_id, sum((e->>'cantidad')::numeric) as cantidad
      from jsonb_array_elements(p_items) e
      group by 1
    ) i
    left join detalle_ventas d on d.id = i.detalle_id and d.venta_id = p_venta_id
    left join productos p on p.id = d.producto_id
  loop
    if v_item.id is null then
      raise exception 'El producto no es de esta venta';
    end if;

    if v_item.cantidad is null or v_item.cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor a cero';
    end if;

    if v_item.unidad = 'unidad' and v_item.cantidad <> trunc(v_item.cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_item.nombre;
    end if;

    if v_item.cantidad > v_item.vendida - v_item.cantidad_devuelta then
      raise exception 'Solo quedan % de "%" por devolver',
        trim_scale(v_item.vendida - v_item.cantidad_devuelta), v_item.nombre;
    end if;

    v_bruto := v_bruto - v_item.total_devuelto
      + round(v_item.total * (v_item.cantidad_devuelta + v_item.cantidad) / v_item.vendida);
  end loop;

  -- Si la venta tuvo descuento, se devuelve lo que de verdad se pagó.
  monto := coalesce(round(v_bruto * v_venta.total / nullif(v_venta.subtotal, 0)), 0) - v_venta.devuelto;

  -- Primero baja la deuda. Lo que sobra es plata que el cliente ya había pagado.
  select id, saldo_pendiente into v_fiado_id, v_saldo from fiados where venta_id = p_venta_id;
  deuda := least(monto, coalesce(v_saldo, 0));

  select
    coalesce(sum(d.monto - d.monto_otro - d.monto_deuda), 0) as en_efectivo,
    coalesce(sum(d.monto_efectivo), 0) as efectivo,
    coalesce(sum(d.monto_otro) filter (where d.medio_otro = p_medio), 0) as otro
  into v_previo
  from devoluciones d
  where d.venta_id = p_venta_id;

  -- Por tarjeta o transferencia vuelve, como máximo, lo que entró por ahí.
  v_pagado_otro := case
    when p_medio = 'tarjeta' then v_venta.pago_tarjeta
    when p_medio = 'transferencia' and v_venta.medio_pago = 'transferencia' then v_venta.total
    else 0
  end;
  if p_medio <> 'efectivo' then
    v_pagado_otro := v_pagado_otro + coalesce(
      (select sum(a.monto) from abonos_fiados a where a.fiado_id = v_fiado_id and a.medio_pago = p_medio), 0
    );
  end if;
  otro := least(monto - deuda, greatest(v_pagado_otro - v_previo.otro, 0));

  efectivo := redondear_efectivo(v_previo.en_efectivo + monto - deuda - otro) - v_previo.efectivo;
end;
$$ language plpgsql;

alter function calcular_devolucion(uuid, jsonb, text) set search_path = public;
revoke execute on function calcular_devolucion(uuid, jsonb, text) from public;

create or replace function devolver_productos(
  p_venta_id uuid,
  p_items jsonb,
  p_medio text default 'efectivo',
  p_motivo text default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_venta ventas%rowtype;
  v_monto record;
  v_item record;
  v_devolucion_id uuid;
  v_caja_id uuid;
  v_total_nuevo numeric;
begin
  -- Bloquea la venta y su deuda, para que no entre otra devolución ni un abono a la vez.
  select * into v_venta from ventas where id = p_venta_id for update;
  perform 1 from fiados where venta_id = p_venta_id for update;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Elige al menos un producto para devolver';
  end if;

  select * into v_monto from calcular_devolucion(p_venta_id, p_items, p_medio);

  insert into devoluciones (
    venta_id, motivo, usuario_id, usuario_nombre, monto, monto_efectivo, monto_otro, medio_otro, monto_deuda
  )
  values (
    p_venta_id, p_motivo, p_usuario_id, p_usuario_nombre, v_monto.monto, v_monto.efectivo, v_monto.otro,
    case when v_monto.otro > 0 then p_medio end, v_monto.deuda
  )
  returning id into v_devolucion_id;

  for v_item in
    select d.*, i.devolver
    from (
      select (e->>'detalle_id')::uuid as detalle_id, sum((e->>'cantidad')::numeric) as devolver
      from jsonb_array_elements(p_items) e
      group by 1
    ) i
    join detalle_ventas d on d.id = i.detalle_id
    order by d.producto_id
  loop
    v_total_nuevo := round(v_item.total * (v_item.cantidad_devuelta + v_item.devolver) / v_item.cantidad);

    update detalle_ventas
    set cantidad_devuelta = cantidad_devuelta + v_item.devolver,
        total_devuelto = v_total_nuevo
    where id = v_item.id;

    insert into detalle_devoluciones (devolucion_id, detalle_venta_id, cantidad, total)
    values (v_devolucion_id, v_item.id, v_item.devolver, v_total_nuevo - v_item.total_devuelto);

    update productos set stock = stock + v_item.devolver where id = v_item.producto_id;
  end loop;

  update ventas set devuelto = devuelto + v_monto.monto where id = p_venta_id;

  update fiados
  set saldo_pendiente = saldo_pendiente - v_monto.deuda,
      estado = case
        when v_venta.devuelto + v_monto.monto = v_venta.total then 'anulado'
        when saldo_pendiente = v_monto.deuda then 'pagado'
        else estado
      end
  where venta_id = p_venta_id;

  -- El efectivo sale de la caja de hoy, aunque la venta sea de otro día.
  if v_monto.efectivo > 0 then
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
      v_monto.efectivo,
      'Devolución de la venta #' || left(p_venta_id::text, 8),
      p_usuario_nombre
    );
  end if;

  return v_devolucion_id;
end;
$$ language plpgsql;

alter function devolver_productos(uuid, jsonb, text, text, uuid, text) set search_path = public;
revoke execute on function devolver_productos(uuid, jsonb, text, text, uuid, text) from public;
