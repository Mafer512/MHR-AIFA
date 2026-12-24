-- Reportes de infracción de seguridad operacional (Anexo 3, Enmienda 20).
--
-- Sólo se guardan datos: la firma es una imagen pequeña dentro del registro y
-- no se sube ningún archivo ni se manda correo. El PDF se arma en el equipo
-- cuando alguien lo descarga.
--
-- Quién puede qué (vista "infracciones" del panel de permisos):
--   ver       → consultar reportes y el seguimiento por persona
--   editar    → además, capturar reportes y agregar la firma del superior
--   admin     → además, anular un reporte (no se borra: queda con el motivo)
-- Un usuario sin la vista configurada no la ve: son datos personales.
-- Un reporte guardado no se modifica.

-- ── Permiso por vista, igual que js/services/permissions-service.js ─────────
create or replace function public.mhr_puede(p_vista text, p_editar boolean default false)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select public.mhr_es_miembro() and coalesce((
        select case
            when lower(coalesce(ur.role, '')) in ('admin', 'superuser', 'superadmin') then true
            when not coalesce((ur.permissions -> 'allowed_sections') ? p_vista, false) then false
            when not p_editar then true
            when jsonb_typeof(ur.permissions -> 'secciones_edicion') = 'array'
                then (ur.permissions -> 'secciones_edicion') ? p_vista
            else lower(coalesce(ur.role, '')) in ('editor', 'inspector', 'control_fauna', 'servicio_medico', 'colab_editor')
        end
        from public.user_roles ur
        where ur.user_id = auth.uid()
    ), false);
$$;

revoke all on function public.mhr_puede(text, boolean) from public, anon;
grant execute on function public.mhr_puede(text, boolean) to authenticated;

-- ── Tablas ──────────────────────────────────────────────────────────────────
create table if not exists public.infracciones_folios (
    anio   int primary key,
    ultimo int not null
);
alter table public.infracciones_folios enable row level security;
revoke all on public.infracciones_folios from anon, authenticated;

create table if not exists public.infracciones (
    id               uuid primary key default gen_random_uuid(),
    folio            text not null unique,
    formato          text not null,
    fecha            date not null,
    hora             time not null,
    tia              text,
    infractor        text not null,
    empresa          text not null,
    lugar            text not null,
    infraccion       text,
    conceptos        smallint[] not null,
    oficial          text not null,
    firma_oficial    text not null,
    firmante         text not null,
    superior         text,
    firma_infractor  text,
    firmado_en       timestamptz,
    observaciones    text,
    creado_por       uuid references auth.users (id) on delete set null,
    creado_en        timestamptz not null default now(),
    anulada_en       timestamptz,
    anulada_por      uuid references auth.users (id) on delete set null,
    motivo_anulacion text,

    constraint infracciones_tia check (tia is null or char_length(tia) between 1 and 30),
    constraint infracciones_infractor check (char_length(infractor) between 2 and 120),
    constraint infracciones_empresa check (char_length(empresa) between 1 and 120),
    constraint infracciones_lugar check (char_length(lugar) between 1 and 160),
    constraint infracciones_infraccion check (infraccion is null or char_length(infraccion) <= 500),
    constraint infracciones_conceptos check (
        cardinality(conceptos) between 1 and 34 and 1 <= all (conceptos) and 34 >= all (conceptos)),
    constraint infracciones_oficial check (char_length(oficial) between 2 and 120),
    constraint infracciones_firma_oficial check (
        char_length(firma_oficial) <= 300000 and firma_oficial ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$'),
    -- infractor: firmó él · superior: se negó y firmó su superior · nadie: se negó y falta el superior
    constraint infracciones_firmante check (firmante in ('infractor', 'superior', 'nadie')),
    constraint infracciones_firma_infractor check (
        (firmante = 'nadie') = (firma_infractor is null)
        and (firma_infractor is null or (char_length(firma_infractor) <= 300000
             and firma_infractor ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$'))),
    constraint infracciones_superior check (
        (firmante = 'superior') = (superior is not null)
        and (superior is null or char_length(superior) between 2 and 120)),
    constraint infracciones_observaciones check (observaciones is null or char_length(observaciones) <= 1000),
    constraint infracciones_anulada check (
        (anulada_en is null) = (motivo_anulacion is null)
        and (motivo_anulacion is null or char_length(motivo_anulacion) between 3 and 300))
);

create index if not exists infracciones_fecha_idx on public.infracciones (fecha desc, hora desc);
create index if not exists infracciones_tia_idx on public.infracciones (tia) where tia is not null;

-- ── Al capturar ─────────────────────────────────────────────────────────────
create or replace function public.mhr_infraccion_preparar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    n int;
begin
    -- Lo pone la base, no quien captura
    new.formato := 'Anexo 3 · Enmienda 20';
    new.creado_por := auth.uid();
    new.creado_en := now();
    new.firmado_en := case when new.firmante = 'nadie' then null else now() end;
    new.anulada_en := null;
    new.anulada_por := null;
    new.motivo_anulacion := null;

    new.tia := nullif(upper(regexp_replace(coalesce(new.tia, ''), '\s+', '', 'g')), '');
    new.infractor := regexp_replace(btrim(new.infractor), '\s+', ' ', 'g');
    new.empresa := regexp_replace(btrim(new.empresa), '\s+', ' ', 'g');
    new.lugar := regexp_replace(btrim(new.lugar), '\s+', ' ', 'g');
    new.oficial := regexp_replace(btrim(new.oficial), '\s+', ' ', 'g');
    new.superior := nullif(regexp_replace(btrim(coalesce(new.superior, '')), '\s+', ' ', 'g'), '');
    new.infraccion := nullif(btrim(coalesce(new.infraccion, '')), '');
    new.observaciones := nullif(btrim(coalesce(new.observaciones, '')), '');

    -- Negarse a firmar es el concepto 1
    if new.firmante in ('superior', 'nadie') then
        new.conceptos := array_append(new.conceptos, 1::smallint);
    end if;
    new.conceptos := array(select distinct c from unnest(new.conceptos) c where c is not null order by c);

    if new.fecha > (now() at time zone 'America/Mexico_City')::date + 1 then
        raise exception 'La fecha de la infracción no puede ser futura' using errcode = '22023';
    end if;
    if new.fecha < date '2022-01-01' then
        raise exception 'La fecha de la infracción no es válida' using errcode = '22023';
    end if;

    insert into public.infracciones_folios (anio, ultimo)
    values (extract(year from new.fecha)::int, 1)
    on conflict (anio) do update set ultimo = public.infracciones_folios.ultimo + 1
    returning ultimo into n;
    new.folio := 'INF-' || extract(year from new.fecha)::int || '-' || lpad(n::text, 4, '0');
    return new;
end;
$$;

revoke all on function public.mhr_infraccion_preparar() from public, anon, authenticated;

drop trigger if exists mhr_infraccion_preparar on public.infracciones;
create trigger mhr_infraccion_preparar
    before insert on public.infracciones
    for each row execute function public.mhr_infraccion_preparar();

-- ── Permisos ────────────────────────────────────────────────────────────────
alter table public.infracciones enable row level security;
revoke all on public.infracciones from anon, authenticated;
grant select on public.infracciones to authenticated;
-- El id lo pone el equipo para que reintentar sin conexión no duplique
grant insert (id, fecha, hora, tia, infractor, empresa, lugar, infraccion, conceptos,
              oficial, firma_oficial, firmante, superior, firma_infractor, observaciones)
    on public.infracciones to authenticated;

drop policy if exists infracciones_leer on public.infracciones;
create policy infracciones_leer on public.infracciones
    for select to authenticated
    using (public.mhr_puede('infracciones'));

drop policy if exists infracciones_capturar on public.infracciones;
create policy infracciones_capturar on public.infracciones
    for insert to authenticated
    with check (public.mhr_puede('infracciones', true));

-- ── Firma posterior del superior jerárquico ─────────────────────────────────
create or replace function public.mhr_infraccion_firma_superior(p_id uuid, p_superior text, p_firma text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_superior text := regexp_replace(btrim(coalesce(p_superior, '')), '\s+', ' ', 'g');
begin
    if not public.mhr_puede('infracciones', true) then
        raise exception 'No autorizado' using errcode = '42501';
    end if;
    if char_length(v_superior) < 2 then
        raise exception 'Falta el nombre del superior' using errcode = '22023';
    end if;
    update public.infracciones
       set firmante = 'superior', superior = v_superior, firma_infractor = p_firma, firmado_en = now()
     where id = p_id and firmante = 'nadie' and anulada_en is null;
    if not found then
        raise exception 'El reporte ya tiene firma o está anulado' using errcode = 'P0002';
    end if;
end;
$$;

revoke all on function public.mhr_infraccion_firma_superior(uuid, text, text) from public, anon;
grant execute on function public.mhr_infraccion_firma_superior(uuid, text, text) to authenticated;

-- ── Anular (sólo administradores) ───────────────────────────────────────────
create or replace function public.mhr_infraccion_anular(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.mhr_is_admin() then
        raise exception 'Sólo un administrador puede anular un reporte' using errcode = '42501';
    end if;
    update public.infracciones
       set anulada_en = now(), anulada_por = auth.uid(), motivo_anulacion = btrim(coalesce(p_motivo, ''))
     where id = p_id and anulada_en is null;
    if not found then
        raise exception 'El reporte no existe o ya está anulado' using errcode = 'P0002';
    end if;
end;
$$;

revoke all on function public.mhr_infraccion_anular(uuid, text) from public, anon;
grant execute on function public.mhr_infraccion_anular(uuid, text) to authenticated;

notify pgrst, 'reload schema';
