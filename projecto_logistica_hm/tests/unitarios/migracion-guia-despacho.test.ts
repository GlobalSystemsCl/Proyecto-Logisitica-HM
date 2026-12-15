import { describe, expect, it } from 'vitest';
import { MAX_LARGO_GUIA } from '@/lib/guiaDespacho';
import { cuerpoFuncion, leerMigracion, normalizarSql } from '../mocks/sql';

/** Contrato de la migración 20261216120000: guía, camión y conductor se guardan al despachar. */
const NOMBRE = '20261216120000_guia_despacho.sql';

describe('Migración guía de despacho', () => {
  const sql = leerMigracion('migrations', NOMBRE);
  const n = normalizarSql(sql);

  it('should_allow_one_active_guide_per_request_with_app_max_length', () => {
    expect(n).toContain('on public.guia_despacho (solicitud_id) where anulada_en is null');
    expect(n).toContain(`char_length(btrim(numero)) between 1 and ${MAX_LARGO_GUIA}`);
  });

  it('should_save_guide_and_transport_when_dispatching_a_scheduled_request', () => {
    const c = cuerpoFuncion(sql, 'fn_despachar_solicitud');
    expect(c).toContain("if v_estado <> 'calendarizada'");
    expect(c).toContain('insert into public.guia_despacho');
    expect(c).toContain('set numero_guia = btrim(p_numero_guia)');
    expect(c).toContain("set estado = 'en_transito'");
    expect(c).toContain('patente_camion = p_patente');
  });

  it('should_void_guide_and_clear_transport_when_reverting', () => {
    const c = cuerpoFuncion(sql, 'fn_revertir_despacho_solicitud');
    expect(c).toContain('set anulada_en = now()');
    expect(c).toContain('set numero_guia = null');
    expect(c).toContain('patente_camion = null');
  });

  it('should_be_server_only_and_have_a_rollback', () => {
    expect(n).toContain('alter table public.guia_despacho enable row level security');
    expect(n).toContain('revoke all on public.guia_despacho from anon, authenticated');
    expect(n).toContain('revoke execute on function public.fn_despachar_solicitud(uuid, uuid, text, uuid, text, text) from public, anon, authenticated');
    expect(n).toContain('revoke execute on function public.fn_revertir_despacho_solicitud(uuid) from public, anon, authenticated');
    expect(normalizarSql(leerMigracion('rollback', NOMBRE))).toContain('drop table if exists public.guia_despacho');
  });
});
