-- =============================================================================
-- Guía de despacho: el transporte se define al despachar (2026-12-15)
-- =============================================================================
-- La guía, la empresa, la patente y el conductor se conocen cuando el camión
-- sale, no al programar. Esta migración crea:
--   1. guia_despacho: en qué guía (y camión) va cada solicitud. Una guía puede
--      llevar varias solicitudes, así que el número se puede repetir. Si el
--      despacho se revierte, la fila queda anulada como historial.
--   2. fn_despachar_solicitud y fn_revertir_despacho_solicitud: guardan la guía
--      y cambian el estado en una sola transacción. También copian los datos a
--      solicitud (transportista_id, patente_camion, conductor_nombre) y a
--      solicitud_vehiculo.numero_guia, que es de donde leen las pantallas y los
--      reportes.
--
-- Datos existentes: registra las guías ya despachadas y quita el camión a las
-- solicitudes que aún no salen (se indicará al despachar).
--
-- Rollback: supabase/rollback/20261216120000_guia_despacho.sql
-- =============================================================================

begin;

create table if not exists public.guia_despacho (
  id                uuid primary key default gen_random_uuid(),
  numero            text not null,
  solicitud_id      uuid not null references public.solicitud (id) on delete cascade,
  transportista_id  uuid not null references public.transportista (id),
  patente_camion    text not null,
  conductor_nombre  text not null,
  fecha_despacho    timestamptz not null default now(),
  despachado_por    uuid references public.usuario (id) on delete set null,
  -- Despacho revertido: el vehículo no salió con esta guía.
  anulada_en        timestamptz,
  constraint guia_despacho_numero_largo check (char_length(btrim(numero)) between 1 and 40),
  constraint guia_despacho_patente_formato check (patente_camion ~ '^[A-Z0-9]{5,8}$'),
  constraint guia_despacho_conductor_largo check (char_length(btrim(conductor_nombre)) between 3 and 120)
);

-- Una solicitud tiene a lo más una guía vigente.
create unique index if not exists guia_despacho_solicitud_vigente_idx
  on public.guia_despacho (solicitud_id) where anulada_en is null;
create index if not exists guia_despacho_numero_idx on public.guia_despacho (numero);
create index if not exists guia_despacho_transportista_id_idx on public.guia_despacho (transportista_id);

-- Solo la usa el servidor.
alter table public.guia_despacho enable row level security;
revoke all on public.guia_despacho from anon, authenticated;
grant select, insert, update, delete on public.guia_despacho to service_role;

create or replace function public.fn_despachar_solicitud(
  p_solicitud_id uuid,
  p_usuario_id uuid,
  p_numero_guia text,
  p_transportista_id uuid,
  p_patente text,
  p_conductor text
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado public.estado_solicitud;
  v_ahora  timestamptz := now();
begin
  select s.estado into v_estado
  from public.solicitud s
  where s.id = p_solicitud_id
  for update;

  if not found then
    raise exception 'Solicitud no encontrada.' using errcode = 'P0001';
  end if;
  if v_estado <> 'calendarizada' then
    raise exception 'Solo las solicitudes programadas pueden despacharse.' using errcode = 'P0001';
  end if;

  update public.solicitud_vehiculo
  set numero_guia = btrim(p_numero_guia)
  where solicitud_id = p_solicitud_id;
  if not found then
    raise exception 'La solicitud no tiene vehículo para despachar.' using errcode = 'P0001';
  end if;

  insert into public.guia_despacho
    (numero, solicitud_id, transportista_id, patente_camion, conductor_nombre, fecha_despacho, despachado_por)
  values
    (btrim(p_numero_guia), p_solicitud_id, p_transportista_id, p_patente, btrim(p_conductor), v_ahora, p_usuario_id);

  update public.solicitud
  set estado = 'en_transito',
      fecha_despacho = v_ahora,
      fecha_inicio_transito = v_ahora,
      posicion_prioridad = null,
      transportista_id = p_transportista_id,
      patente_camion = p_patente,
      conductor_nombre = btrim(p_conductor)
  where id = p_solicitud_id;

  return v_ahora;
end;
$$;

create or replace function public.fn_revertir_despacho_solicitud(p_solicitud_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado public.estado_solicitud;
begin
  select s.estado into v_estado
  from public.solicitud s
  where s.id = p_solicitud_id
  for update;

  if not found then
    raise exception 'Solicitud no encontrada.' using errcode = 'P0001';
  end if;
  if v_estado <> 'en_transito' then
    raise exception 'Solo se revierte el despacho de una solicitud en tránsito.' using errcode = 'P0001';
  end if;

  update public.guia_despacho
  set anulada_en = now()
  where solicitud_id = p_solicitud_id and anulada_en is null;

  update public.solicitud_vehiculo set numero_guia = null where solicitud_id = p_solicitud_id;

  update public.solicitud
  set estado = 'calendarizada',
      fecha_despacho = null,
      fecha_inicio_transito = null,
      posicion_prioridad = null,
      transportista_id = null,
      patente_camion = null,
      conductor_nombre = null
  where id = p_solicitud_id;
end;
$$;

revoke execute on function public.fn_despachar_solicitud(uuid, uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fn_despachar_solicitud(uuid, uuid, text, uuid, text, text) to service_role;
revoke execute on function public.fn_revertir_despacho_solicitud(uuid) from public, anon, authenticated;
grant execute on function public.fn_revertir_despacho_solicitud(uuid) to service_role;

-- Guías ya despachadas.
insert into public.guia_despacho
  (numero, solicitud_id, transportista_id, patente_camion, conductor_nombre, fecha_despacho, despachado_por)
select g.numero, s.id, s.transportista_id, s.patente_camion, btrim(s.conductor_nombre),
       coalesce(s.fecha_despacho, s.fecha_inicio_transito, now()), s.logistica_id
from public.solicitud s
cross join lateral (
  select min(btrim(sv.numero_guia)) as numero
  from public.solicitud_vehiculo sv
  where sv.solicitud_id = s.id
) g
where s.estado in ('en_transito', 'entregada', 'finalizada')
  and g.numero is not null
  and s.transportista_id is not null
  and s.patente_camion is not null
  and char_length(btrim(s.conductor_nombre)) between 3 and 120
on conflict do nothing;

-- Lo que aún no sale no tiene camión.
update public.solicitud
set transportista_id = null, patente_camion = null, conductor_nombre = null
where estado in ('pendiente_aprobacion', 'aprobada', 'priorizada', 'asignada', 'calendarizada')
  and (transportista_id is not null or patente_camion is not null or conductor_nombre is not null);

commit;
