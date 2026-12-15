import { describe, expect, it } from 'vitest';
import { cuerpoFuncion, leerMigracion, normalizarSql } from '../mocks/sql';

/** Contrato de la migración 20261215120000: un vehículo por solicitud y cruce con los traslados internos. */

const NOMBRE = '20261215120000_un_vehiculo_por_solicitud.sql';

describe('Migración un vehículo por solicitud', () => {
  const sql = leerMigracion('migrations', NOMBRE);
  const normal = normalizarSql(sql);

  it('should_reject_a_second_vehicle_only_on_insert', () => {
    expect(cuerpoFuncion(sql, 'fn_validar_un_vehiculo_por_solicitud')).toContain('cada solicitud lleva un solo vehículo.');
    expect(normal).toContain(
      'create trigger tr_validar_un_vehiculo_por_solicitud before insert on public.solicitud_vehiculo for each row execute function public.fn_validar_un_vehiculo_por_solicitud();'
    );
  });

  it('should_block_vehicles_with_an_active_internal_transfer', () => {
    const reserva = cuerpoFuncion(sql, 'fn_validar_reserva_unica_vehiculo');
    const traslado = cuerpoFuncion(sql, 'fn_validar_vehiculo_trasladable');
    for (const cuerpo of [reserva, traslado]) expect(cuerpo).toContain("t.estado in ('pendiente', 'en_transito')");
    expect(traslado).toContain('tv.traslado_id <> new.traslado_id');
  });

  it('should_cancel_pending_transfers_without_moving_the_vehicle', () => {
    const cuerpo = cuerpoFuncion(sql, 'fn_cancelar_traslado_interno');
    expect(cuerpo).toContain("if v_estado not in ('pendiente', 'en_transito') then");
    expect(cuerpo).toContain("if v_estado = 'en_transito' then update public.vehiculo set ubicacion = p_ubicacion");
  });

  it('should_be_transactional_and_have_a_rollback', () => {
    expect(normal.startsWith('begin;')).toBe(true);
    expect(normal.endsWith('commit;')).toBe(true);
    const rollback = leerMigracion('rollback', NOMBRE);
    expect(normalizarSql(rollback)).toContain('drop function if exists public.fn_validar_un_vehiculo_por_solicitud();');
    expect(cuerpoFuncion(rollback, 'fn_validar_reserva_unica_vehiculo')).not.toContain('traslado_interno');
    expect(cuerpoFuncion(rollback, 'fn_cancelar_traslado_interno')).toContain("if v_estado <> 'en_transito' then");
  });
});
