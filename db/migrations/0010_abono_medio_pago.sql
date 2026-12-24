-- Migración: con qué se paga cada abono. Los anteriores entraron todos como efectivo.

alter table abonos_fiados
  add column if not exists medio_pago text not null default 'efectivo'
  check (medio_pago in ('efectivo', 'tarjeta', 'transferencia'));

-- Con un parámetro más sería otra función: la anterior seguiría existiendo.
drop function if exists registrar_abono(uuid, numeric, text, text);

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

  if p_monto > v_fiado.saldo_pendiente then
    raise exception 'El abono supera el saldo pendiente';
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

  v_nuevo_saldo := v_fiado.saldo_pendiente - p_monto;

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
