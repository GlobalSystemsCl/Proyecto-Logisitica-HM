-- Rollback de 20261216130000_guia_despacho_traslados.sql
-- Borra de guia_despacho las guías de traslados: el dato sigue en
-- traslado_interno y traslado_interno_vehiculo.
begin;

drop function if exists public.fn_despachar_traslado_interno(uuid, uuid, text, uuid, text, text);

delete from public.guia_despacho where solicitud_id is null;
alter table public.guia_despacho drop constraint if exists guia_despacho_un_movimiento;
drop index if exists public.guia_despacho_traslado_vigente_idx;
alter table public.guia_despacho drop column if exists traslado_id;
alter table public.guia_despacho alter column solicitud_id set not null;

commit;
