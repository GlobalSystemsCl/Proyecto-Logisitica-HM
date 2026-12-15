import { describe, expect, it } from 'vitest';
import { TIPO_NOTIFICACION_POR_EVENTO } from '@/lib/notificaciones-app';
import { cuerpoFuncion, leerMigracion, normalizarSql } from '../mocks/sql';

/** Contrato de la migración 20261216140000: patente y conductor opcionales, y revertir el despacho de traslados. */
const NOMBRE = '20261216140000_despacho_camion_opcional.sql';

describe('Migración despacho con camión opcional', () => {
  const sql = leerMigracion('migrations', NOMBRE);
  const n = normalizarSql(sql);

  it('should_allow_guides_without_plate_or_driver', () => {
    expect(n).toContain('alter column patente_camion drop not null');
    expect(n).toContain('alter column conductor_nombre drop not null');
  });

  it('should_void_guide_and_return_transfer_to_pending_when_reverting', () => {
    const c = cuerpoFuncion(sql, 'fn_revertir_despacho_traslado_interno');
    expect(c).toContain("if v_estado <> 'en_transito'");
    expect(c).toContain('set anulada_en = now()');
    expect(c).toContain('set numero_guia = null');
    expect(c).toContain("set estado = 'pendiente'");
    expect(c).toContain('fecha_despacho = null');
    expect(c).toContain('transportista_id = null');
  });

  it('should_add_the_notification_type_used_by_the_app', () => {
    expect(sql).toContain(`'${TIPO_NOTIFICACION_POR_EVENTO.traslado_interno_despacho_revertido}'`);
  });

  it('should_be_server_only_and_have_a_rollback', () => {
    expect(n).toContain('revoke execute on function public.fn_revertir_despacho_traslado_interno(uuid) from public, anon, authenticated');
    expect(normalizarSql(leerMigracion('rollback', NOMBRE))).toContain('drop function if exists public.fn_revertir_despacho_traslado_interno(uuid)');
  });
});
