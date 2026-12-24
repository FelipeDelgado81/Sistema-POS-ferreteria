-- Migración: impresora de tickets y cajón de dinero. Parte sin impresora elegida: no se imprime nada.

create table if not exists impresora (
  -- Una sola fila: hay una impresora por ferretería.
  id boolean primary key default true check (id),
  -- El nombre que tiene en Windows. Sin nombre está apagada.
  nombre text,
  -- Letras por línea: 48 en papel de 80 mm y 32 en el de 58 mm.
  ancho integer not null default 48 check (ancho in (32, 48)),
  al_vender boolean not null default true,
  cajon boolean not null default true,
  sin_tildes boolean not null default false,
  encabezado text not null default 'Ferretería ASR',
  pie text not null default 'Gracias por su compra'
);
insert into impresora default values on conflict (id) do nothing;
alter table impresora enable row level security;
