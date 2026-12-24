-- Solo para PostgreSQL local, una vez y antes de schema.sql.
-- Supabase trae estos roles y schema.sql les asigna permisos. Aquí nadie puede
-- iniciar sesión con ellos; se quitan cuando el sistema deje de usar Supabase.
do $$
declare
  rol text;
begin
  foreach rol in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = rol) then
      execute format('create role %I nologin', rol);
    end if;
  end loop;
end $$;
