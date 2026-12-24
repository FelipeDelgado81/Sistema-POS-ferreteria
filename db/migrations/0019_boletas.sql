-- Migración: boletas electrónicas y su fila de envío al SII. Queda vacía mientras no se activen.

create table if not exists boletas (
  id uuid primary key default gen_random_uuid(),
  -- Sin borrado en cascada: la boleta se guarda aunque se quiera borrar la venta.
  venta_id uuid not null unique references ventas(id),
  -- El número del SII. Se asigna al emitir y no se repite nunca.
  folio integer unique check (folio > 0),
  estado text not null default 'por_emitir'
    check (estado in ('por_emitir', 'pendiente', 'enviada', 'aceptada', 'rechazada')),
  -- El archivo firmado, tal como se envía.
  xml text,
  track_id text,
  intentos integer not null default 0,
  proximo_intento timestamptz not null default now(),
  ultimo_error text,
  emitida timestamptz,
  enviada timestamptz,
  -- Cuánto de lo anulado o devuelto ya tiene su nota de crédito.
  nota_credito numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  check (estado = 'por_emitir' or (folio is not null and xml is not null and emitida is not null))
);

create index if not exists idx_boletas_por_atender on boletas(proximo_intento)
  where estado in ('por_emitir', 'pendiente', 'enviada');
alter table boletas enable row level security;
