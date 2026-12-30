-- Fotos de la TIA y de la unidad infractora en los reportes de infracción.
--
-- Son datos personales: van dentro de la base, como las firmas, y no como
-- archivos en Storage, así que no existe ningún enlace que se pueda compartir.
-- Tabla aparte para que la lista de reportes no las cargue; se leen al abrir
-- un reporte.
--
--   ver la vista "infracciones"     → ver las fotos
--   capturar en esa vista           → agregarlas a los reportes propios
-- Una foto guardada no se cambia ni se borra, igual que el reporte.
-- Requiere 20261225_infracciones.sql. Se puede correr varias veces.

create table if not exists public.infracciones_fotos (
    infraccion_id uuid not null references public.infracciones (id) on delete cascade,
    tipo          text not null,
    imagen        text not null,
    creado_por    uuid default auth.uid() references auth.users (id) on delete set null,
    creado_en     timestamptz not null default now(),

    primary key (infraccion_id, tipo),
    constraint infracciones_fotos_tipo check (tipo in ('tia', 'unidad')),
    constraint infracciones_fotos_imagen check (
        char_length(imagen) <= 1500000 and imagen ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$')
);

alter table public.infracciones_fotos enable row level security;
revoke all on public.infracciones_fotos from anon, authenticated;
grant select on public.infracciones_fotos to authenticated;
grant insert (infraccion_id, tipo, imagen) on public.infracciones_fotos to authenticated;

drop policy if exists infracciones_fotos_leer on public.infracciones_fotos;
create policy infracciones_fotos_leer on public.infracciones_fotos
    for select to authenticated
    using (public.mhr_puede('infracciones'));

drop policy if exists infracciones_fotos_agregar on public.infracciones_fotos;
create policy infracciones_fotos_agregar on public.infracciones_fotos
    for insert to authenticated
    with check (
        public.mhr_puede('infracciones', true)
        and exists (
            select 1 from public.infracciones i
            where i.id = infraccion_id and i.creado_por = auth.uid()
        )
    );

notify pgrst, 'reload schema';

-- Comprobación: debe mostrar una fila con rls = true y politicas = 2
select c.relname as tabla, c.relrowsecurity as rls,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as politicas
from pg_class c
where c.oid = 'public.infracciones_fotos'::regclass;
