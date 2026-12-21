-- Un solo rol por persona. MHR ya no comparte base con otras aplicaciones, pero
-- el rol se guarda en dos tablas: el panel escribe en user_roles y la app lee
-- usuarios_aplicaciones. Estos disparadores mantienen ambas iguales, sin
-- importar cuál se modifique.

-- usuarios_aplicaciones → user_roles
create or replace function public.mhr_sincronizar_rol()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if tg_op = 'DELETE' then
        delete from public.user_roles where user_id = old.usuario_id;
        return old;
    end if;
    if new.rol is not null then
        insert into public.user_roles (user_id, role, permissions)
        values (new.usuario_id, new.rol, coalesce(new.permisos, '{}'::jsonb))
        on conflict (user_id) do update set role = excluded.role
         where public.user_roles.role is distinct from excluded.role;
    end if;
    return new;
end;
$$;

drop trigger if exists mhr_sincronizar_rol on public.usuarios_aplicaciones;
create trigger mhr_sincronizar_rol
    after insert or delete or update of rol on public.usuarios_aplicaciones
    for each row execute function public.mhr_sincronizar_rol();

-- user_roles → usuarios_aplicaciones
create or replace function public.mhr_sincronizar_membresia()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if new.role is not null then
        insert into public.usuarios_aplicaciones (usuario_id, aplicacion_id, rol, permisos, estado)
        select new.user_id, a.id, new.role, coalesce(new.permissions, '{}'::jsonb), 'ACTIVO'
          from public.aplicaciones a
         where a.clave = 'MHR'
        on conflict (usuario_id, aplicacion_id) do update
           set rol = excluded.rol, updated_at = now()
         where public.usuarios_aplicaciones.rol is distinct from excluded.rol;
    end if;
    return new;
end;
$$;

drop trigger if exists mhr_sincronizar_membresia on public.user_roles;
create trigger mhr_sincronizar_membresia
    after insert or update of role on public.user_roles
    for each row execute function public.mhr_sincronizar_membresia();

revoke all on function public.mhr_sincronizar_rol() from public, anon, authenticated;
revoke all on function public.mhr_sincronizar_membresia() from public, anon, authenticated;

notify pgrst, 'reload schema';
