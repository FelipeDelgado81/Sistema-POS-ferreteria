-- Migración: usuarios y sesiones propios, en reemplazo de Supabase Auth.

create table if not exists usuarios (
  id uuid primary key default gen_random_uuid(),
  usuario text not null unique check (usuario = lower(usuario) and usuario !~ '\s' and usuario <> ''),
  nombre text not null,
  rol text not null check (rol in ('admin', 'seller')),
  password_hash text not null,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Guarda la huella del token, no el token: leer la base no sirve para entrar.
create table if not exists sesiones (
  token_hash text primary key,
  usuario_id uuid not null references usuarios(id) on delete cascade,
  expira timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_sesiones_usuario_id on sesiones(usuario_id);

alter table usuarios enable row level security;
alter table sesiones enable row level security;

drop trigger if exists set_usuarios_updated_at on usuarios;
create trigger set_usuarios_updated_at
before update on usuarios
for each row execute function set_updated_at();
