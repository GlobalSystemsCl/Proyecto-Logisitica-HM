-- =============================================================================
-- Traslados internos: el transporte también se define al despachar (2026-12-15)
-- =============================================================================
-- Misma regla que las solicitudes (20261216120000): al crear el traslado no se
-- pide camión; la guía, la empresa, la patente y el conductor se indican al
-- despachar y quedan en guia_despacho. Cada guía es de una solicitud o de un
-- traslado interno, nunca de ambos.
--
-- Datos existentes: registra las guías de los traslados ya despachados y quita
-- el camión a los pendientes.
--
-- Rollback: supabase/rollback/20261216130000_guia_despacho_traslados.sql
-- =============================================================================

begin;

alter table public.guia_despacho alter column solicitud_id drop not null;
alter table public.guia_despacho
  add column if not exists traslado_id uuid references public.traslado_interno (id) on delete cascade;
alter table public.guia_despacho drop constraint if exists guia_despacho_un_movimiento;
alter table public.guia_despacho
  add constraint guia_despacho_un_movimiento check (num_nonnulls(solicitud_id, traslado_id) = 1);

-- Un traslado tiene a lo más una guía vigente.
create unique index if not exists guia_despacho_traslado_vigente_idx
  on public.guia_despacho (traslado_id) where anulada_en is null;

create or replace function public.fn_despachar_traslado_interno(
  p_traslado_id uuid,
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
  v_estado public.estado_traslado;
  v_ahora  timestamptz := now();
begin
  select t.estado into v_estado
  from public.traslado_interno t
  where t.id = p_traslado_id
  for update;

  if not found then
    raise exception 'Traslado no encontrado.' using errcode = 'P0001';
  end if;
  if v_estado <> 'pendiente' then
    raise exception 'Solo los traslados pendientes pueden despacharse.' using errcode = 'P0001';
  end if;

  update public.traslado_interno_vehiculo
  set numero_guia = btrim(p_numero_guia)
  where traslado_id = p_traslado_id;
  if not found then
    raise exception 'El traslado no tiene vehículo para despachar.' using errcode = 'P0001';
  end if;

  insert into public.guia_despacho
    (numero, traslado_id, transportista_id, patente_camion, conductor_nombre, fecha_despacho, despachado_por)
  values
    (btrim(p_numero_guia), p_traslado_id, p_transportista_id, p_patente, btrim(p_conductor), v_ahora, p_usuario_id);

  update public.traslado_interno
  set estado = 'en_transito',
      fecha_despacho = v_ahora,
      transportista_id = p_transportista_id,
      patente_camion = p_patente,
      conductor_nombre = btrim(p_conductor)
  where id = p_traslado_id;

  return v_ahora;
end;
$$;

revoke execute on function public.fn_despachar_traslado_interno(uuid, uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fn_despachar_traslado_interno(uuid, uuid, text, uuid, text, text) to service_role;

-- Guías de traslados ya despachados.
insert into public.guia_despacho
  (numero, traslado_id, transportista_id, patente_camion, conductor_nombre, fecha_despacho, despachado_por)
select g.numero, t.id, t.transportista_id, t.patente_camion, btrim(t.conductor_nombre),
       coalesce(t.fecha_despacho, now()), t.logistica_id
from public.traslado_interno t
cross join lateral (
  select min(btrim(tv.numero_guia)) as numero
  from public.traslado_interno_vehiculo tv
  where tv.traslado_id = t.id
) g
where t.estado in ('en_transito', 'recepcionado')
  and g.numero is not null
  and t.transportista_id is not null
  and t.patente_camion is not null
  and char_length(btrim(t.conductor_nombre)) between 3 and 120
on conflict do nothing;

-- Lo que aún no sale no tiene camión.
update public.traslado_interno
set transportista_id = null, patente_camion = null, conductor_nombre = null
where estado = 'pendiente'
  and (transportista_id is not null or patente_camion is not null or conductor_nombre is not null);

commit;
