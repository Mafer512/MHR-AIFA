-- Envío de recorridos desde la app de Android.
--
-- La app registra la ubicación con la pantalla apagada, cuando la página ya no
-- está activa y su sesión pudo vencer. Por eso no usa la sesión del oficial:
-- la página genera una llave por recorrido y la registra a nombre de quien
-- inició sesión. Con ella sólo se pueden agregar puntos a ese recorrido y
-- cerrarlo; no sirve para leer nada. En la base queda sólo su huella.

-- ── Llave de cada recorrido ────────────────────────────────────────────────
create table if not exists public.recorrido_llaves (
    recorrido_id uuid primary key,
    user_id      uuid not null references auth.users(id) on delete cascade,
    camioneta    text not null,
    inicio       timestamptz not null,
    huella       bytea not null,
    creada       timestamptz not null default now()
);
-- Sin políticas: sólo la usan las dos funciones siguientes
alter table public.recorrido_llaves enable row level security;
revoke all on public.recorrido_llaves from anon, authenticated;

create or replace function public.mhr_recorrido_preparar(
    p_id uuid, p_camioneta text, p_inicio timestamptz, p_llave text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := auth.uid();
    v_huella bytea := sha256(convert_to(p_llave, 'UTF8'));
begin
    if v_uid is null or not mhr_es_miembro() then
        raise exception 'No autorizado' using errcode = '42501';
    end if;
    if p_id is null or p_inicio is null or p_llave is null or length(p_llave) not between 32 and 100 then
        raise exception 'Datos no válidos' using errcode = '22023';
    end if;
    delete from recorrido_llaves where creada < now() - interval '30 days';

    insert into recorrido_llaves (recorrido_id, user_id, camioneta, inicio, huella)
    values (p_id, v_uid, coalesce(p_camioneta, ''), p_inicio, v_huella)
    on conflict (recorrido_id) do nothing;
    if not found and not exists (select 1 from recorrido_llaves
                                  where recorrido_id = p_id and user_id = v_uid and huella = v_huella) then
        raise exception 'No autorizado' using errcode = '42501';
    end if;
end;
$$;

-- Devuelve true si el recorrido ya se había terminado desde otro lado y el
-- teléfono debe dejar de registrar.
create or replace function public.mhr_recorrido_nativo(
    p_id uuid, p_llave text, p_puntos jsonb default '[]'::jsonb, p_fin timestamptz default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ll  recorrido_llaves%rowtype;
    v_rec recorridos%rowtype;
    v_terminado boolean := false;
begin
    select * into v_ll from recorrido_llaves
     where recorrido_id = p_id and huella = sha256(convert_to(p_llave, 'UTF8'))
       and creada > now() - interval '30 days';
    if not found then
        -- PT404: la API responde 404. La app guarda los puntos y reintenta.
        raise exception 'Recorrido no registrado' using errcode = 'PT404';
    end if;

    select * into v_rec from recorridos where id = p_id for update;
    if v_rec.fin is not null then
        -- Al terminarlo una persona, el fin es posterior a la última señal; al
        -- cerrarse solo por falta de señal son iguales. Si se cerró solo y el
        -- teléfono sigue registrando, vuelve a quedar en curso.
        v_terminado := v_rec.fin > v_rec.ultima_senal
            or exists (select 1 from recorridos where user_id = v_ll.user_id and inicio > v_rec.inicio);
        if not v_terminado and p_fin is null then
            update recorridos set fin = null where id = p_id;
        end if;
    end if;

    -- El resto de la transacción actúa como el dueño de la llave, para pasar por
    -- las mismas reglas que un envío desde la página (incluida la baja del usuario).
    perform set_config('request.jwt.claims',
        json_build_object('sub', v_ll.user_id, 'role', 'authenticated')::text, true);
    perform mhr_recorrido_enviar(p_id, v_ll.camioneta, v_ll.inicio, p_puntos, p_fin);
    return v_terminado;
end;
$$;

revoke all on function public.mhr_recorrido_preparar(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.mhr_recorrido_preparar(uuid, text, timestamptz, text) to authenticated;
revoke all on function public.mhr_recorrido_nativo(uuid, text, jsonb, timestamptz) from public;
grant execute on function public.mhr_recorrido_nativo(uuid, text, jsonb, timestamptz) to anon, authenticated;
