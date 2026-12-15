import { describe, expect, it } from 'vitest';
import { cuerpoFuncion, leerMigracion, normalizarSql } from '../mocks/sql';

/** Contrato de la migración 20261216130000: los traslados internos se despachan con su guía y camión. */
const NOMBRE = '20261216130000_guia_despacho_traslados.sql';

describe('Migración guía de despacho en traslados internos', () => {
  const sql = leerMigracion('migrations', NOMBRE);
  const n = normalizarSql(sql);

  it('should_link_each_guide_to_a_request_or_a_transfer_but_not_both', () => {
    expect(n).toContain('check (num_nonnulls(solicitud_id, traslado_id) = 1)');
    expect(n).toContain('on public.guia_despacho (traslado_id) where anulada_en is null');
  });

  it('should_save_guide_and_transport_when_dispatching_a_pending_transfer', () => {
    const c = cuerpoFuncion(sql, 'fn_despachar_traslado_interno');
    expect(c).toContain("if v_estado <> 'pendiente'");
    expect(c).toContain('insert into public.guia_despacho');
    expect(c).toContain('set numero_guia = btrim(p_numero_guia)');
    expect(c).toContain("set estado = 'en_transito'");
    expect(c).toContain('patente_camion = p_patente');
  });

  it('should_be_server_only_and_have_a_rollback', () => {
    expect(n).toContain('revoke execute on function public.fn_despachar_traslado_interno(uuid, uuid, text, uuid, text, text) from public, anon, authenticated');
    expect(normalizarSql(leerMigracion('rollback', NOMBRE))).toContain('drop column if exists traslado_id');
  });
});
