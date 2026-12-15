-- =============================================================================
-- Despacho: patente y conductor opcionales; revertir despacho de traslados
-- internos (2026-12-15)
-- =============================================================================
-- Al despachar una solicitud o un traslado interno son obligatorios la guía y
-- la empresa de transporte; la patente y el conductor pueden quedar vacíos.
-- Los formatos se siguen validando cuando vienen (un CHECK acepta null), y las
-- funciones de despacho no cambian.
--
-- "Revertir despacho" de un traslado interno: el vehículo no salió o un dato
-- quedó mal. Vuelve a pendiente, anula la guía y limpia el transporte. El
-- vehículo sigue reservado para el traslado.
--
-- Rollback: supabase/rollback/20261216140000_despacho_camion_opcional.sql
-- =============================================================================

begin;

alter table public.guia_despacho alter column patente_camion drop not null;
alter table public.guia_despacho alter column conductor_nombre drop not null;

create or replace function public.fn_revertir_despacho_traslado_interno(p_traslado_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado public.estado_traslado;
begin
  select t.estado into v_estado
  from public.traslado_interno t
  where t.id = p_traslado_id
  for update;

  if not found then
    raise exception 'Traslado no encontrado.' using errcode = 'P0001';
  end if;
  if v_estado <> 'en_transito' then
    raise exception 'Solo se revierte el despacho de un traslado en tránsito.' using errcode = 'P0001';
  end if;

  update public.guia_despacho
  set anulada_en = now()
  where traslado_id = p_traslado_id and anulada_en is null;

  update public.traslado_interno_vehiculo set numero_guia = null where traslado_id = p_traslado_id;

  update public.traslado_interno
  set estado = 'pendiente',
      fecha_despacho = null,
      transportista_id = null,
      patente_camion = null,
      conductor_nombre = null
  where id = p_traslado_id;
end;
$$;

revoke execute on function public.fn_revertir_despacho_traslado_interno(uuid) from public, anon, authenticated;
grant execute on function public.fn_revertir_despacho_traslado_interno(uuid) to service_role;

alter type public.tipo_notificacion add value if not exists 'TRASLADO_INTERNO_DESPACHO_REVERTIDO';

commit;
