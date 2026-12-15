-- Rollback de 20261216140000_despacho_camion_opcional.sql
-- Falla si ya hay guías sin patente o sin conductor: hay que completarlas antes.
-- El valor TRASLADO_INTERNO_DESPACHO_REVERTIDO queda en el enum (PostgreSQL no
-- permite quitarlo); no afecta al código anterior.
begin;

drop function if exists public.fn_revertir_despacho_traslado_interno(uuid);
alter table public.guia_despacho alter column patente_camion set not null;
alter table public.guia_despacho alter column conductor_nombre set not null;

commit;
