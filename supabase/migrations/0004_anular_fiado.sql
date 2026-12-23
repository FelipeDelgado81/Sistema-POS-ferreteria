-- Migración: anular una venta fiada anula también su deuda.
-- Si la deuda ya tiene abonos, no se anula nada: primero hay que decidir cómo
-- se devuelve ese dinero al cliente.
-- Además quita a PUBLIC el permiso de ejecutar las funciones de negocio.
-- Aplicar sobre una base con las migraciones anteriores.

create or replace function anular_venta(p_venta_id uuid, p_motivo text default null)
returns void as $$
declare
  v_detalle record;
begin
  update ventas
  set estado = 'anulada'
  where id = p_venta_id
  and estado = 'completada';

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

  insert into devoluciones (venta_id, motivo)
  values (p_venta_id, p_motivo);
end;
$$ language plpgsql;

alter function anular_venta(uuid, text) set search_path = public;

revoke execute on function procesar_venta(jsonb, text, text, numeric, uuid, numeric) from public, anon, authenticated;
revoke execute on function anular_venta(uuid, text) from public, anon, authenticated;
revoke execute on function registrar_abono(uuid, numeric, text, text) from public, anon, authenticated;
grant execute on function procesar_venta(jsonb, text, text, numeric, uuid, numeric) to service_role;
grant execute on function anular_venta(uuid, text) to service_role;
grant execute on function registrar_abono(uuid, numeric, text, text) to service_role;
