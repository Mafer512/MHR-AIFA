-- Tabletas que registran solas la ruta de la camioneta en que viajan.
--
-- Un administrador da de alta cada tableta una sola vez, desde la propia
-- tableta. Desde entonces la app registra la ubicación mientras esté encendida:
-- un recorrido empieza cuando la tableta se mueve y termina tras 10 minutos sin
-- moverse. Nadie lo inicia ni lo finaliza, y los oficiales no ven nada de esto.
--
-- La tableta no usa la sesión de nadie: tiene una llave propia, de la que la base
-- guarda sólo la huella. Con ella sólo se puede enviar su estado y sus recorridos;
-- no sirve para leer nada. Si un administrador la quita, la llave deja de valer.
--
-- Quién la traía: la página de MHR abierta en esa tableta avisa quién inició
-- sesión (mhr_tableta_en_uso) y el recorrido queda a su nombre.

-- ── Tabletas ───────────────────────────────────────────────────────────────
create table if not exists public.tabletas (
    id            uuid primary key default gen_random_uuid(),
    nombre        text not null unique check (length(btrim(nombre)) between 1 and 40),
    huella        bytea not null,
    configurada   timestamptz not null default now(),
    -- Quién tiene la sesión de MHR abierta en ella, y cuándo lo confirmó la página
    usuario_id    uuid references auth.users(id) on delete set null,
    usuario_visto timestamptz,
    -- Último estado que envió la tableta
    ultima_senal  timestamptz,
    lat           double precision,
    lng           double precision,
    precision_m   real,
    bateria       smallint,
    cargando      boolean,
    gps           text,          -- bien, debil, sin_senal, apagado, sin_permiso
    version_app   text
);

alter table public.tabletas enable row level security;
revoke all on public.tabletas from anon, authenticated;
-- La huella no se lee ni desde la página de administración
grant select (id, nombre, configurada, usuario_id, usuario_visto, ultima_senal, lat, lng,
              precision_m, bateria, cargando, gps, version_app) on public.tabletas to authenticated;
grant update (nombre), delete on public.tabletas to authenticated;

drop policy if exists tabletas_leer on public.tabletas;
create policy tabletas_leer on public.tabletas for select to authenticated using (public.mhr_is_admin());
drop policy if exists tabletas_cambio on public.tabletas;
create policy tabletas_cambio on public.tabletas for update to authenticated
    using (public.mhr_is_admin()) with check (public.mhr_is_admin());
drop policy if exists tabletas_baja on public.tabletas;
create policy tabletas_baja on public.tabletas for delete to authenticated using (public.mhr_is_admin());

alter table public.recorridos add column if not exists tableta_id uuid references public.tabletas(id) on delete set null;
create index if not exists recorridos_tableta_idx on public.recorridos (tableta_id, inicio desc);

-- ── Alta, desde la tableta ─────────────────────────────────────────────────
-- Con un nombre que ya existe se reemplaza esa tableta (p. ej. se cambió el
-- equipo): la llave anterior deja de valer y su historial se conserva.
create or replace function public.mhr_tableta_registrar(p_nombre text, p_llave text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_nombre text := btrim(coalesce(p_nombre, ''));
    v_id uuid;
begin
    if auth.uid() is null or not mhr_is_admin() then
        raise exception 'No autorizado' using errcode = '42501';
    end if;
    if length(v_nombre) not between 1 and 40 or p_llave is null or p_llave !~ '^[0-9a-f]{64}$' then
        raise exception 'Datos no válidos' using errcode = '22023';
    end if;
    insert into tabletas (nombre, huella)
    values (v_nombre, sha256(convert_to(p_llave, 'UTF8')))
    on conflict (nombre) do update set
        huella = excluded.huella, configurada = now(), usuario_id = null, usuario_visto = null,
        ultima_senal = null, lat = null, lng = null, precision_m = null,
        bateria = null, cargando = null, gps = null, version_app = null
    returning id into v_id;
    return v_id;
end;
$$;

-- ── Quién la trae ──────────────────────────────────────────────────────────
-- La página lo avisa al iniciar sesión, cada 5 minutos mientras está abierta y
-- al cerrar sesión. Si hay un recorrido en curso sin nombre, se le pone.
create or replace function public.mhr_tableta_en_uso(p_tableta uuid, p_en_uso boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := auth.uid();
begin
    if v_uid is null or not mhr_es_miembro() then
        raise exception 'No autorizado' using errcode = '42501';
    end if;
    if not p_en_uso then
        update tabletas set usuario_id = null, usuario_visto = null where id = p_tableta and usuario_id = v_uid;
        return;
    end if;
    update tabletas set usuario_id = v_uid, usuario_visto = now() where id = p_tableta;
    update recorridos set user_id = v_uid,
           oficial = coalesce((select nullif(btrim(full_name), '') from profiles where id = v_uid), 'Sin nombre')
     where tableta_id = p_tableta and fin is null and user_id is null;
end;
$$;

-- ── Envío desde la tableta ─────────────────────────────────────────────────
-- p_estado: {"t": ms, "lat", "lng", "prec", "bateria", "cargando", "gps", "version"}
-- p_recorridos: [{"id", "inicio": ms, "fin": ms o null, "puntos": [[ms, lat, lng, m/s, rumbo, precisión], …]}, …]
-- Repetirlo no duplica nada: la tableta reintenta con tranquilidad sin señal.
-- Si la tableta se quitó, responde 410 y la app deja de registrar.
create or replace function public.mhr_tableta_enviar(
    p_tableta uuid, p_llave text, p_estado jsonb default '{}'::jsonb, p_recorridos jsonb default '[]'::jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_tab   tabletas%rowtype;
    v_r     jsonb;
    v_id    uuid;
    v_ini   timestamptz;
    v_fin   timestamptz;
    v_rec   recorridos%rowtype;
    v_ult   record;
    v_uid   uuid;
    v_otro  uuid;
    v_t     timestamptz;
begin
    select * into v_tab from tabletas
     where id = p_tableta and huella = sha256(convert_to(coalesce(p_llave, ''), 'UTF8'))
       for update;
    if not found then
        -- PT410: la API responde 410
        raise exception 'Tableta dada de baja' using errcode = 'PT410';
    end if;
    if jsonb_typeof(p_recorridos) <> 'array'
       or (select coalesce(sum(jsonb_array_length(coalesce(e -> 'puntos', '[]'))), 0)
             from jsonb_array_elements(p_recorridos) e) > 1000 then
        raise exception 'Lote no válido' using errcode = '22023';
    end if;

    -- Estado de la tableta
    if jsonb_typeof(p_estado) = 'object' and p_estado ? 't' then
        v_t := least(now(), to_timestamp((p_estado ->> 't')::double precision / 1000));
        if v_tab.ultima_senal is null or v_t >= v_tab.ultima_senal then
            update tabletas set
                ultima_senal = v_t,
                lat = coalesce((p_estado ->> 'lat')::double precision, lat),
                lng = coalesce((p_estado ->> 'lng')::double precision, lng),
                precision_m = coalesce((p_estado ->> 'prec')::real, precision_m),
                bateria = (p_estado ->> 'bateria')::smallint,
                cargando = (p_estado ->> 'cargando')::boolean,
                gps = left(p_estado ->> 'gps', 20),
                version_app = left(p_estado ->> 'version', 20)
             where id = p_tableta;
        end if;
    end if;

    -- Quien tenía la sesión abierta en las últimas 12 horas
    v_uid := case when v_tab.usuario_visto > now() - interval '12 hours' then v_tab.usuario_id end;

    for v_r in select * from jsonb_array_elements(p_recorridos) loop
        v_id  := (v_r ->> 'id')::uuid;
        v_ini := to_timestamp((v_r ->> 'inicio')::double precision / 1000);
        v_fin := to_timestamp((v_r ->> 'fin')::double precision / 1000);
        -- Lo que la base ya no acepta se descarta, para no atorar lo demás
        continue when v_ini > now() + interval '10 minutes' or v_ini < now() - interval '30 days';

        insert into recorridos (id, user_id, oficial, camioneta, inicio, ultima_senal, tableta_id)
        values (v_id, v_uid,
                case when v_uid is null then 'Sin sesión iniciada'
                     else coalesce((select nullif(btrim(full_name), '') from profiles where id = v_uid), 'Sin nombre') end,
                v_tab.nombre, v_ini, v_ini, p_tableta)
        on conflict (id) do nothing;
        if found then
            -- Si quedó otro abierto (se apagó en camino), termina en su última señal
            for v_otro in update recorridos set fin = ultima_senal
                           where tableta_id = p_tableta and fin is null and id <> v_id and inicio <= v_ini
                       returning id loop
                perform mhr_recorrido_resumir(v_otro);
            end loop;
        end if;

        select * into v_rec from recorridos where id = v_id for update;
        if v_rec.tableta_id is distinct from p_tableta then
            raise exception 'No autorizado' using errcode = '42501';
        end if;

        insert into recorrido_puntos (recorrido_id, t, lat, lng, velocidad, rumbo, precision_m)
        select v_id, to_timestamp((e ->> 0)::double precision / 1000), (e ->> 1)::double precision, (e ->> 2)::double precision,
               (e ->> 3)::real, (e ->> 4)::real, (e ->> 5)::real
          from jsonb_array_elements(coalesce(v_r -> 'puntos', '[]')) e
         where (e ->> 1)::double precision between -90 and 90
           and (e ->> 2)::double precision between -180 and 180
           and to_timestamp((e ->> 0)::double precision / 1000)
               between v_ini - interval '5 minutes' and now() + interval '10 minutes'
        on conflict do nothing;

        -- Termina cuando dejó de moverse: lo registrado después, ya detenida, sobra
        if v_fin is not null then
            delete from recorrido_puntos where recorrido_id = v_id and t > v_fin;
        end if;

        select * into v_ult from recorrido_puntos where recorrido_id = v_id order by t desc limit 1;
        -- Sólo la tableta lo termina: si se cerró solo por falta de señal, se reabre
        update recorridos set
            lat = coalesce(v_ult.lat, lat), lng = coalesce(v_ult.lng, lng),
            velocidad = v_ult.velocidad, rumbo = coalesce(v_ult.rumbo, rumbo), precision_m = v_ult.precision_m,
            ultima_senal = coalesce(v_ult.t, ultima_senal),
            fin = case when v_fin is not null then greatest(v_fin, inicio) end
         where id = v_id
        returning * into v_rec;

        if v_rec.fin is not null then
            perform mhr_recorrido_resumir(v_id);
        end if;
    end loop;
    return true;
end;
$$;

revoke all on function public.mhr_tableta_registrar(text, text) from public, anon;
grant execute on function public.mhr_tableta_registrar(text, text) to authenticated;
revoke all on function public.mhr_tableta_en_uso(uuid, boolean) from public, anon;
grant execute on function public.mhr_tableta_en_uso(uuid, boolean) to authenticated;
revoke all on function public.mhr_tableta_enviar(uuid, text, jsonb, jsonb) from public;
grant execute on function public.mhr_tableta_enviar(uuid, text, jsonb, jsonb) to anon, authenticated;

-- Sin tiempo real a propósito: el mapa consulta las tabletas cada minuto, que es
-- lo que tardan en mandar su estado, y así la huella no viaja a ninguna página.
