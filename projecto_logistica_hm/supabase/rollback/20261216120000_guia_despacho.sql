-- Rollback de 20261216120000_guia_despacho.sql
-- Los datos del despacho siguen en solicitud y solicitud_vehiculo. No devuelve
-- el camión a las solicitudes programadas: hay que indicarlo de nuevo.
begin;

drop function if exists public.fn_despachar_solicitud(uuid, uuid, text, uuid, text, text);
drop function if exists public.fn_revertir_despacho_solicitud(uuid);
drop table if exists public.guia_despacho;

commit;
