-- =============================================================================
-- Un vehículo por solicitud y cruce con los traslados internos (2026-12-15)
-- =============================================================================
-- 1. Cada solicitud lleva un solo vehículo (decisión del 2026-12-15), igual que
--    los traslados internos. Se valida al insertar: las solicitudes antiguas
--    con más de uno no se tocan.
-- 2. Un vehículo en un traslado interno pendiente o en tránsito no se puede
--    pedir en una solicitud ni tener otro traslado.
-- 3. Un traslado interno `pendiente` se puede cancelar; el vehículo conserva
--    su ubicación porque nunca salió.
--
-- Se puede aplicar antes o después del código.
-- Rollback: supabase/rollback/20261215120000_un_vehiculo_por_solicitud.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Un vehículo por solicitud
-- -----------------------------------------------------------------------------
create or replace function public.fn_validar_un_vehiculo_por_solicitud()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtext('solicitud_un_vehiculo:' || new.solicitud_id::text));
  if exists (
    select 1 from public.solicitud_vehiculo sv
    where sv.solicitud_id = new.solicitud_id
  ) then
    raise exception 'Cada solicitud lleva un solo vehículo.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.fn_validar_un_vehiculo_por_solicitud() from public, anon, authenticated;

drop trigger if exists tr_validar_un_vehiculo_por_solicitud on public.solicitud_vehiculo;
create trigger tr_validar_un_vehiculo_por_solicitud
  before insert on public.solicitud_vehiculo
  for each row execute function public.fn_validar_un_vehiculo_por_solicitud();

-- -----------------------------------------------------------------------------
-- 2. Solicitudes y traslados internos no comparten vehículo
-- -----------------------------------------------------------------------------
create or replace function public.fn_validar_reserva_unica_vehiculo()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.disponibilidad is distinct from 'reservado' then return new; end if;
  if tg_op = 'UPDATE' and old.disponibilidad = 'reservado' and old.vehiculo_id = new.vehiculo_id then return new; end if;
  perform pg_advisory_xact_lock(hashtext('reserva_vehiculo:' || new.vehiculo_id::text));
  if exists (
    select 1 from public.solicitud_vehiculo sv
    where sv.vehiculo_id = new.vehiculo_id and sv.disponibilidad = 'vendido'
  ) then
    raise exception 'El vehículo ya fue vendido y no se puede reservar.' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from public.solicitud_vehiculo sv
    join public.solicitud s on s.id = sv.solicitud_id
    where sv.vehiculo_id = new.vehiculo_id
      and sv.disponibilidad = 'reservado'
      and sv.solicitud_id <> new.solicitud_id
      and s.estado in ('pendiente_aprobacion', 'aprobada', 'pendiente', 'priorizada',
                       'asignada', 'calendarizada', 'despachada', 'en_transito', 'entregada')
  ) then
    raise exception 'El vehículo ya está reservado en otra solicitud activa.' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from public.traslado_interno_vehiculo tv
    join public.traslado_interno t on t.id = tv.traslado_id
    where tv.vehiculo_id = new.vehiculo_id
      and tv.disponibilidad = 'reservado'
      and t.estado in ('pendiente', 'en_transito')
  ) then
    raise exception 'El vehículo está en un traslado interno pendiente o en tránsito.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.fn_validar_vehiculo_trasladable()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtext('reserva_vehiculo:' || new.vehiculo_id::text));
  if exists (
    select 1 from public.solicitud_vehiculo sv
    where sv.vehiculo_id = new.vehiculo_id and sv.disponibilidad = 'vendido'
  ) then
    raise exception 'El vehículo ya fue vendido y no se puede trasladar.' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from public.solicitud_vehiculo sv
    join public.solicitud s on s.id = sv.solicitud_id
    where sv.vehiculo_id = new.vehiculo_id
      and sv.disponibilidad = 'reservado'
      and s.estado in ('pendiente_aprobacion', 'aprobada', 'pendiente', 'priorizada',
                       'asignada', 'calendarizada', 'despachada', 'en_transito', 'entregada')
  ) then
    raise exception 'El vehículo está reservado en una solicitud activa y no se puede trasladar.' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from public.traslado_interno_vehiculo tv
    join public.traslado_interno t on t.id = tv.traslado_id
    where tv.vehiculo_id = new.vehiculo_id
      and tv.disponibilidad = 'reservado'
      and tv.traslado_id <> new.traslado_id
      and t.estado in ('pendiente', 'en_transito')
  ) then
    raise exception 'El vehículo ya tiene un traslado interno pendiente o en tránsito.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Cancelar también los traslados pendientes
-- -----------------------------------------------------------------------------
create or replace function public.fn_cancelar_traslado_interno(
  p_traslado_id uuid,
  p_usuario_id uuid,
  p_motivo text,
  p_ubicacion bigint
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado    public.estado_traslado;
  v_destino   bigint;
  v_vehiculos uuid[];
begin
  select t.estado, t.destino_id into v_estado, v_destino
  from public.traslado_interno t
  where t.id = p_traslado_id
  for update;

  if not found then
    raise exception 'Traslado no encontrado.' using errcode = 'P0001';
  end if;
  if v_estado not in ('pendiente', 'en_transito') then
    raise exception 'Solo los traslados pendientes o en tránsito pueden cancelarse.' using errcode = 'P0001';
  end if;
  if p_motivo is null or length(btrim(p_motivo)) < 5 then
    raise exception 'El motivo de la cancelación es obligatorio (mínimo 5 caracteres).' using errcode = 'P0001';
  end if;
  if p_ubicacion is not null and not exists (select 1 from public.sucursal s where s.id = p_ubicacion) then
    raise exception 'La sucursal indicada como ubicación no existe.' using errcode = 'P0001';
  end if;

  update public.traslado_interno
  set estado = 'cancelado',
      motivo_cancelacion = btrim(p_motivo),
      fecha_cancelacion = now(),
      cancelado_por = p_usuario_id
  where id = p_traslado_id;

  with liberadas as (
    update public.traslado_interno_vehiculo
    set disponibilidad = 'liberado'
    where traslado_id = p_traslado_id and disponibilidad = 'reservado'
    returning vehiculo_id
  )
  select coalesce(array_agg(vehiculo_id), '{}') into v_vehiculos from liberadas;

  -- Pendiente: el vehículo nunca salió, conserva su ubicación.
  if v_estado = 'en_transito' then
    update public.vehiculo set ubicacion = p_ubicacion where id = any(v_vehiculos);
  end if;

  -- El destino ya no recibirá el vehículo.
  perform public.fn_recalcular_slots_sucursal(v_destino);
end;
$$;

commit;
