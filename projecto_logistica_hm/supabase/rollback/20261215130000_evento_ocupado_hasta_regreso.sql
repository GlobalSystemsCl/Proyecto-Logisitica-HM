-- Rollback de 20261215130000_evento_ocupado_hasta_regreso.sql
begin;

drop function if exists public.fn_registrar_regreso_evento(uuid, bigint);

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

  -- Evento: sin sucursal destino; el vehículo vuelve al inventario
  if new.tipo_solicitud = 'evento' or v_destino is null then
    update public.solicitud_vehiculo
    set disponibilidad = 'liberado'
    where solicitud_id = new.id and disponibilidad = 'reservado';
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

commit;
