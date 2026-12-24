-- Migración: la devolución en efectivo de una venta de otro día sale de la caja de hoy.

-- Con un parámetro más sería otra función: la anterior seguiría existiendo.
drop function if exists anular_venta(uuid, text, uuid, text);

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
  if p_devolver_efectivo and v_venta.medio_pago = 'efectivo' and v_venta.total > 0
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
      v_venta.total,
      'Devolución de la venta #' || left(v_venta.id::text, 8),
      p_usuario_nombre
    );
  end if;
end;
$$ language plpgsql;

alter function anular_venta(uuid, text, uuid, text, boolean) set search_path = public;

revoke execute on function anular_venta(uuid, text, uuid, text, boolean) from public;
