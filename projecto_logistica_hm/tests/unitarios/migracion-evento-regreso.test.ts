import { describe, expect, it } from 'vitest';
import { cuerpoFuncion, leerMigracion, normalizarSql } from '../mocks/sql';

/** Contrato de la migración 20261215130000: el vehículo de un evento se libera al volver. */
const NOMBRE = '20261215130000_evento_ocupado_hasta_regreso.sql';

describe('Migración evento ocupado hasta su regreso', () => {
  const sql = leerMigracion('migrations', NOMBRE);

  it('should_keep_event_vehicle_reserved_on_reception', () => {
    expect(cuerpoFuncion(sql, 'fn_entregar_solicitud_vehiculos')).not.toContain("disponibilidad = 'liberado'");
  });

  it('should_release_and_relocate_vehicle_before_closing', () => {
    const cuerpo = cuerpoFuncion(sql, 'fn_registrar_regreso_evento');
    expect(cuerpo).toContain("v_tipo <> 'evento' or v_estado <> 'entregada'");
    expect(cuerpo.indexOf("set disponibilidad = 'liberado'")).toBeLessThan(cuerpo.indexOf("set estado = 'finalizada'"));
    expect(cuerpo).toContain('set ubicacion = p_ubicacion where id = any(v_vehiculos)');
  });

  it('should_only_be_callable_by_the_server_and_have_a_rollback', () => {
    expect(normalizarSql(sql)).toContain('revoke execute on function public.fn_registrar_regreso_evento(uuid, bigint) from public, anon, authenticated;');
    const rollback = leerMigracion('rollback', NOMBRE);
    expect(normalizarSql(rollback)).toContain('drop function if exists public.fn_registrar_regreso_evento(uuid, bigint);');
    expect(cuerpoFuncion(rollback, 'fn_entregar_solicitud_vehiculos')).toContain("set disponibilidad = 'liberado'");
  });
});
