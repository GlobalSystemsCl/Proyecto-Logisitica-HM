-- Rollback de 20261215120000_un_vehiculo_por_solicitud.sql
begin;

drop trigger if exists tr_validar_un_vehiculo_por_solicitud on public.solicitud_vehiculo;
drop function if exists public.fn_validar_un_vehiculo_por_solicitud();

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
  return new;
end;
$$;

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
  if v_estado <> 'en_transito' then
    raise exception 'Solo los traslados en tránsito pueden cancelarse.' using errcode = 'P0001';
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

  update public.vehiculo set ubicacion = p_ubicacion where id = any(v_vehiculos);

  -- El destino ya no recibirá el vehículo.
  perform public.fn_recalcular_slots_sucursal(v_destino);
end;
$$;

commit;
