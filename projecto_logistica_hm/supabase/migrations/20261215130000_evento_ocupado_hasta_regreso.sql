-- =============================================================================
-- El vehículo de un evento sigue ocupado hasta su regreso (2026-12-15)
-- =============================================================================
-- Antes, al recibirlo en el evento se liberaba de inmediato y se podía pedir o
-- trasladar mientras seguía allá. Ahora queda reservado y se libera al
-- registrar el regreso, que también indica en qué sucursal quedó.
--
-- Los eventos recepcionados antes de aplicarla ya liberaron su vehículo:
-- registrar su regreso solo cierra la solicitud.
--
-- Rollback: supabase/rollback/20261215130000_evento_ocupado_hasta_regreso.sql
-- =============================================================================

begin;

create or replace function public.fn_entregar_solicitud_vehiculos()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_destino bigint;
  v_origen  bigint;
begin
  if new.estado <> 'entregada' or old.estado = new.estado then
    return new;
  end if;

  v_destino := new.sucursal_destino;
  v_origen  := new.sucursal;

  -- Evento: el vehículo está en el evento y sigue reservado. Lo libera
  -- fn_registrar_regreso_evento.
  if new.tipo_solicitud = 'evento' or v_destino is null then
    return new;
  end if;

  -- El vehículo llega y queda estacionado en la sucursal destino
  update public.vehiculo v
  set ubicacion = v_destino
  from public.solicitud_vehiculo sv
  where sv.solicitud_id = new.id
    and sv.vehiculo_id = v.id
    and sv.disponibilidad = 'reservado';

  -- La solicitud entregada ya no cuenta como reserva y el vehículo cuenta
  -- como físico en el destino: el recálculo fija ambos contadores.
  perform public.fn_recalcular_slots_sucursal(v_destino);
  if v_origen is not null and v_origen <> v_destino then
    perform public.fn_recalcular_slots_sucursal(v_origen);
  end if;

  return new;
end;
$$;

create or replace function public.fn_registrar_regreso_evento(
  p_solicitud_id uuid,
  p_ubicacion bigint
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado    public.estado_solicitud;
  v_tipo      public.tipo_solicitud;
  v_vehiculos uuid[];
begin
  select s.estado, s.tipo_solicitud into v_estado, v_tipo
  from public.solicitud s
  where s.id = p_solicitud_id
  for update;

  if not found then
    raise exception 'Solicitud no encontrada.' using errcode = 'P0001';
  end if;
  if v_tipo <> 'evento' or v_estado <> 'entregada' then
    raise exception 'Solo se registra el regreso de un vehículo que está en un evento.' using errcode = 'P0001';
  end if;
  if p_ubicacion is null or not exists (select 1 from public.sucursal s where s.id = p_ubicacion) then
    raise exception 'La sucursal indicada como ubicación no existe.' using errcode = 'P0001';
  end if;

  with liberadas as (
    update public.solicitud_vehiculo
    set disponibilidad = 'liberado'
    where solicitud_id = p_solicitud_id and disponibilidad = 'reservado'
    returning vehiculo_id
  )
  select coalesce(array_agg(vehiculo_id), '{}') into v_vehiculos from liberadas;

  -- Los slots los recalcula el trigger de vehiculo.
  update public.vehiculo set ubicacion = p_ubicacion where id = any(v_vehiculos);

  -- fecha_entrega_cliente la completa tr_registrar_fechas_flujo.
  update public.solicitud
  set estado = 'finalizada', posicion_prioridad = null
  where id = p_solicitud_id;
end;
$$;

revoke execute on function public.fn_registrar_regreso_evento(uuid, bigint) from public, anon, authenticated;
grant execute on function public.fn_registrar_regreso_evento(uuid, bigint) to service_role;

commit;
