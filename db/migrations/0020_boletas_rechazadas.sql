-- Migración: volver a emitir una boleta rechazada, con otro folio y sin borrar la anterior.

alter table boletas
  drop constraint if exists boletas_venta_id_key,
  drop constraint if exists boletas_estado_check,
  add constraint boletas_estado_check check (
    estado in ('por_emitir', 'pendiente', 'enviada', 'aceptada', 'rechazada', 'por_reemplazar', 'reemplazada')
  );

-- Una sola boleta vigente por venta.
create unique index if not exists idx_boletas_venta_vigente on boletas(venta_id) where estado <> 'reemplazada';
