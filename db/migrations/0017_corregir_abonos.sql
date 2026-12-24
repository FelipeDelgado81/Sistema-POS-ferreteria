-- Migración: corregir un abono mal registrado y pagar varios fiados con un solo abono.

alter table abonos_fiados
  -- Un pago que cubre varias deudas deja un abono en cada una, todos con el mismo pago_id.
  add column if not exists pago_id uuid not null default gen_random_uuid(),
  -- Lo que bajó la deuda: en efectivo puede diferir del monto por el redondeo.
  add column if not exists monto_deuda numeric(12, 2) not null default 0,
  add column if not exists usuario text,
  -- Al corregir un abono, el nuevo conserva la fecha del pago. Esta es la de anotarlo.
  add column if not exists registrado_at timestamptz not null default now(),
  add column if not exists anulado_at timestamptz,
  add column if not exists anulado_por text,
  add column if not exists anulado_motivo text;

create index if not exists idx_abonos_fiados_pago_id on abonos_fiados(pago_id);

update abonos_fiados set monto_deuda = monto, registrado_at = fecha where monto_deuda = 0;

-- Lo que falta para completar una deuda ya pagada es el redondeo de su último abono en efectivo.
update abonos_fiados a
set monto_deuda = a.monto + r.redondeo
from (
  select
    (select id from abonos_fiados where fiado_id = f.id and medio_pago = 'efectivo' order by fecha desc, id limit 1) as abono_id,
    v.total
      - (select coalesce(sum(monto_deuda), 0) from devoluciones where venta_id = v.id)
      - (select coalesce(sum(monto), 0) from abonos_fiados where fiado_id = f.id) as redondeo
  from fiados f
  join ventas v on v.id = f.venta_id
  where f.estado = 'pagado'
) r
where a.id = r.abono_id and r.redondeo between -4 and 5 and a.monto_deuda = a.monto;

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
    and abonos_fiados.anulado_at is null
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
      (select sum(a.monto) from abonos_fiados a where a.fiado_id = v_fiado_id and a.medio_pago = p_medio and a.anulado_at is null), 0
    );
  end if;
  otro := least(monto - deuda, greatest(v_pagado_otro - v_previo.otro, 0));

  efectivo := redondear_efectivo(v_previo.en_efectivo + monto - deuda - otro) - v_previo.efectivo;
end;
$$ language plpgsql;

alter function calcular_devolucion(uuid, jsonb, text) set search_path = public;
revoke execute on function calcular_devolucion(uuid, jsonb, text) from public;

-- Reparte un pago entre las deudas de la lista, en ese orden.
create or replace function repartir_abono(
  p_fiados uuid[],
  p_monto numeric,
  p_medio_pago text,
  p_notas text,
  p_usuario text,
  p_pago_id uuid,
  p_fecha timestamptz default now()
)
returns void as $$
declare
  v_fiado record;
  v_total numeric;
  v_mayor uuid;
  v_redondeo numeric := 0;
  v_resto numeric;
  v_deuda numeric;
begin
  if p_monto is null or p_monto <= 0 then
    raise exception 'El monto del abono debe ser mayor a cero';
  end if;

  perform 1 from fiados where id = any(p_fiados) order by id for update;

  select sum(saldo_pendiente), (array_agg(id order by saldo_pendiente desc))[1]
  into v_total, v_mayor
  from fiados
  where id = any(p_fiados) and estado = 'pendiente';

  -- El saldo completo en efectivo se paga redondeado: los pesos sueltos no quedan como
  -- deuda. La diferencia se anota en la deuda más grande.
  if p_medio_pago = 'efectivo' and p_monto = redondear_efectivo(v_total) then
    v_redondeo := p_monto - v_total;
  elsif v_total is null or p_monto > v_total then
    raise exception 'El abono supera el saldo pendiente';
  end if;
  v_resto := p_monto - v_redondeo;

  for v_fiado in
    select id, saldo_pendiente
    from fiados
    where id = any(p_fiados) and estado = 'pendiente'
    order by array_position(p_fiados, id)
  loop
    exit when v_resto <= 0;
    v_deuda := least(v_fiado.saldo_pendiente, v_resto);
    v_resto := v_resto - v_deuda;

    insert into abonos_fiados (fiado_id, monto, monto_deuda, notas, medio_pago, usuario, pago_id, fecha)
    values (
      v_fiado.id,
      v_deuda + case when v_fiado.id = v_mayor then v_redondeo else 0 end,
      v_deuda,
      nullif(trim(p_notas), ''),
      p_medio_pago,
      p_usuario,
      p_pago_id,
      p_fecha
    );

    update fiados
    set saldo_pendiente = saldo_pendiente - v_deuda,
        estado = case when saldo_pendiente = v_deuda then 'pagado' else estado end
    where id = v_fiado.id;
  end loop;
end;
$$ language plpgsql;

alter function repartir_abono(uuid[], numeric, text, text, text, uuid, timestamptz) set search_path = public;
revoke execute on function repartir_abono(uuid[], numeric, text, text, text, uuid, timestamptz) from public;

create or replace function cobrar_fiados(
  p_cliente_id uuid,
  p_fiados uuid[],
  p_monto numeric,
  p_notas text,
  p_usuario text,
  p_medio_pago text
)
returns uuid as $$
declare
  v_pago_id uuid := gen_random_uuid();
  v_caja_id uuid;
begin
  perform repartir_abono(p_fiados, p_monto, p_medio_pago, p_notas, p_usuario, v_pago_id);

  -- Solo el efectivo entra a la caja: contar una transferencia la descuadraría.
  if p_medio_pago = 'efectivo' then
    select id into v_caja_id
    from caja_diaria
    where fecha = (now() at time zone 'America/Santiago')::date
    and estado = 'abierta'
    for share;

    if v_caja_id is null then
      raise exception 'No hay una caja abierta hoy para registrar el abono';
    end if;

    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (
      v_caja_id,
      'ingreso',
      p_monto,
      'Abono fiado - ' || coalesce((select razon_social from clientes where id = p_cliente_id), 'Cliente'),
      p_usuario
    );
  end if;

  return v_pago_id;
end;
$$ language plpgsql;

alter function cobrar_fiados(uuid, uuid[], numeric, text, text, text) set search_path = public;
revoke execute on function cobrar_fiados(uuid, uuid[], numeric, text, text, text) from public;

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
  v_pago_id uuid;
begin
  select * into v_fiado from fiados where id = p_fiado_id for update;

  if not found then
    raise exception 'Fiado no encontrado';
  end if;

  if v_fiado.estado <> 'pendiente' then
    raise exception 'El fiado no está pendiente';
  end if;

  v_pago_id := cobrar_fiados(v_fiado.cliente_id, array[p_fiado_id], p_monto, p_notas, p_usuario, p_medio_pago);
  return (select id from abonos_fiados where pago_id = v_pago_id);
end;
$$ language plpgsql;

alter function registrar_abono(uuid, numeric, text, text, text) set search_path = public;

-- Un solo pago para todo lo que debe el cliente, desde lo más antiguo.
create or replace function registrar_abono_cliente(
  p_cliente_id uuid,
  p_monto numeric,
  p_notas text default null,
  p_usuario text default null,
  p_medio_pago text default 'efectivo'
)
returns uuid as $$
declare
  v_fiados uuid[];
begin
  select array_agg(id order by fecha, id) into v_fiados
  from fiados
  where cliente_id = p_cliente_id and estado = 'pendiente';

  if v_fiados is null then
    raise exception 'El cliente no tiene deuda pendiente';
  end if;

  return cobrar_fiados(p_cliente_id, v_fiados, p_monto, p_notas, p_usuario, p_medio_pago);
end;
$$ language plpgsql;

alter function registrar_abono_cliente(uuid, numeric, text, text, text) set search_path = public;
revoke execute on function registrar_abono_cliente(uuid, numeric, text, text, text) from public;

-- Anula un pago mal registrado y, si `p_monto` es mayor que cero, anota el correcto en
-- su lugar, con la fecha del original.
create or replace function corregir_abono(
  p_pago_id uuid,
  p_monto numeric,
  p_medio_pago text,
  p_motivo text default null,
  p_usuario text default null
)
returns uuid as $$
declare
  v_fiados uuid[];
  v_pago record;
  v_caja caja_diaria%rowtype;
  v_cliente_id uuid;
  v_descripcion text;
  v_saldo numeric;
  v_pago_nuevo uuid;
begin
  if p_monto is null or p_monto < 0 then
    raise exception 'El monto correcto debe ser cero o más';
  end if;

  perform 1
  from fiados
  where id in (select fiado_id from abonos_fiados where pago_id = p_pago_id)
  order by id
  for update;

  select array_agg(f.id order by f.fecha, f.id), (array_agg(f.cliente_id))[1]
  into v_fiados, v_cliente_id
  from abonos_fiados a
  join fiados f on f.id = a.fiado_id
  where a.pago_id = p_pago_id and a.anulado_at is null;

  if v_fiados is null then
    raise exception 'El abono no existe o ya se corrigió';
  end if;

  if exists (
    select 1
    from devoluciones d
    join fiados f on f.venta_id = d.venta_id
    where f.id = any(v_fiados) and d.monto > d.monto_deuda
  ) then
    raise exception 'Ya se devolvió plata de esta venta: el abono no se puede corregir';
  end if;

  select sum(monto) as monto, min(medio_pago) as medio, min(notas) as notas, min(fecha) as fecha
  into v_pago
  from abonos_fiados
  where pago_id = p_pago_id;

  -- El efectivo se corrige en la caja del día en que se recibió. Si es de otro día y ya
  -- se cerró, el error quedó como faltante o sobrante en ese cierre: no se toca ninguna.
  if v_pago.medio = 'efectivo' or (p_monto > 0 and p_medio_pago = 'efectivo') then
    select * into v_caja
    from caja_diaria
    where fecha = (v_pago.fecha at time zone 'America/Santiago')::date
    for share;

    if v_caja.estado = 'cerrada' and v_caja.fecha = (now() at time zone 'America/Santiago')::date then
      raise exception 'La caja de hoy está cerrada: reábrela para corregir un abono en efectivo';
    end if;
  end if;

  update fiados f
  set saldo_pendiente = f.saldo_pendiente + a.monto_deuda,
      estado = 'pendiente'
  from abonos_fiados a
  where a.pago_id = p_pago_id and a.fiado_id = f.id;

  update abonos_fiados
  set anulado_at = now(),
      anulado_por = p_usuario,
      anulado_motivo = nullif(trim(p_motivo), '')
  where pago_id = p_pago_id;

  v_descripcion := 'Corrección de abono - ' || coalesce((select razon_social from clientes where id = v_cliente_id), 'Cliente');

  if v_pago.medio = 'efectivo' and v_caja.estado = 'abierta' then
    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (v_caja.id, 'retiro', v_pago.monto, v_descripcion, p_usuario);
  end if;

  if p_monto = 0 then
    return null;
  end if;

  -- Si lo recibido era más que esas deudas, sigue con las otras del cliente.
  select sum(saldo_pendiente) into v_saldo from fiados where id = any(v_fiados);
  if p_monto > v_saldo and not (p_medio_pago = 'efectivo' and p_monto = redondear_efectivo(v_saldo)) then
    v_fiados := v_fiados || coalesce(
      (
        select array_agg(id order by fecha, id)
        from fiados
        where cliente_id = v_cliente_id and estado = 'pendiente' and id <> all(v_fiados)
      ),
      '{}'
    );
  end if;

  v_pago_nuevo := gen_random_uuid();
  perform repartir_abono(v_fiados, p_monto, p_medio_pago, v_pago.notas, p_usuario, v_pago_nuevo, v_pago.fecha);

  if p_medio_pago = 'efectivo' and v_caja.estado = 'abierta' then
    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (v_caja.id, 'ingreso', p_monto, v_descripcion, p_usuario);
  end if;

  return v_pago_nuevo;
end;
$$ language plpgsql;

alter function corregir_abono(uuid, numeric, text, text, text) set search_path = public;
revoke execute on function corregir_abono(uuid, numeric, text, text, text) from public;
