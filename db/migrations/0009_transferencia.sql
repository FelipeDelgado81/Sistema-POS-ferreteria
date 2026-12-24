-- Migración: pago con transferencia bancaria.

alter table ventas drop constraint if exists ventas_medio_pago_check;
alter table ventas add constraint ventas_medio_pago_check
  check (medio_pago in ('efectivo', 'tarjeta', 'transferencia', 'fiado'));

alter table caja_diaria
  add column if not exists ventas_transferencia numeric(12, 2) not null default 0 check (ventas_transferencia >= 0);
