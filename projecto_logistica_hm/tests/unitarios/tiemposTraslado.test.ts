import { describe, expect, it } from 'vitest';
import {
  DIAS_MISMA_ZONA,
  diasEntreZonas,
  errorFechaMinimaEntrega,
  fechaMinimaEntrega,
  nombreZona,
  sumarDiasHabiles,
  textoPlazo,
  ZONA,
  zonasPorSucursal,
} from '@/lib/tiemposTraslado';

// 2026-12-15 es martes.
const HOY = '2026-12-15';

// Sucursales de prueba y su zona.
const VINA = 101;
const TORQUEMADA = 410;
const SANTIAGO = 112;
const LONQUEN = 409;
const TALCA = 126;
const ANTOFAGASTA = 123;
const SIN_ZONA = 999;
const ZONAS = zonasPorSucursal([
  { id: VINA, zona_id: ZONA.CENTRO },
  { id: TORQUEMADA, zona_id: ZONA.CENTRO },
  { id: SANTIAGO, zona_id: ZONA.SANTIAGO },
  { id: LONQUEN, zona_id: ZONA.SANTIAGO },
  { id: TALCA, zona_id: ZONA.SUR },
  { id: ANTOFAGASTA, zona_id: ZONA.NORTE },
  { id: SIN_ZONA, zona_id: null },
]);

describe('zonasPorSucursal', () => {
  it('should_map_branch_id_to_zone_and_null_when_branch_has_no_zone', () => {
    expect(zonasPorSucursal([{ id: 1, zona_id: 2 }, { id: 3 }])).toEqual({ 1: 2, 3: null });
  });
});

describe('nombreZona', () => {
  it('should_name_known_zones_and_fallback_for_new_ones', () => {
    expect(nombreZona(ZONA.SUR)).toBe('Sur');
    expect(nombreZona(7)).toBe('Zona 7');
  });
});

describe('diasEntreZonas', () => {
  it('should_return_two_days_within_the_same_zone', () => {
    expect(diasEntreZonas(ZONA.CENTRO, ZONA.CENTRO)).toBe(DIAS_MISMA_ZONA);
    expect(diasEntreZonas(ZONA.NORTE, ZONA.NORTE)).toBe(2);
  });

  it('should_return_agreed_days_between_zones_in_both_directions', () => {
    expect(diasEntreZonas(ZONA.NORTE, ZONA.CENTRO)).toBe(10);
    expect(diasEntreZonas(ZONA.CENTRO, ZONA.NORTE)).toBe(10);
    expect(diasEntreZonas(ZONA.SUR, ZONA.CENTRO)).toBe(7);
    expect(diasEntreZonas(ZONA.SANTIAGO, ZONA.SUR)).toBe(5);
    expect(diasEntreZonas(ZONA.CENTRO, ZONA.SANTIAGO)).toBe(5);
    expect(diasEntreZonas(ZONA.SANTIAGO, ZONA.NORTE)).toBe(10);
    expect(diasEntreZonas(ZONA.SUR, ZONA.NORTE)).toBe(10);
  });

  it('should_return_null_when_a_zone_is_missing_or_pair_is_undefined', () => {
    expect(diasEntreZonas(null, ZONA.SUR)).toBeNull();
    expect(diasEntreZonas(ZONA.SUR, undefined)).toBeNull();
    expect(diasEntreZonas(7, ZONA.SUR)).toBeNull();
  });
});

describe('textoPlazo', () => {
  it('should_describe_route_between_zones', () => {
    expect(textoPlazo(ZONA.NORTE, ZONA.CENTRO, 10)).toBe('Norte → Centro: 10 días hábiles');
  });

  it('should_describe_route_within_a_zone', () => {
    expect(textoPlazo(ZONA.CENTRO, ZONA.CENTRO, 2)).toBe('dentro de la zona Centro: 2 días hábiles');
  });
});

describe('sumarDiasHabiles', () => {
  it('should_skip_weekends', () => {
    expect(sumarDiasHabiles('2026-12-18', 1)).toBe('2026-12-21'); // viernes + 1 → lunes
    expect(sumarDiasHabiles(HOY, 7)).toBe('2026-12-24');
  });

  it('should_return_same_date_when_days_is_zero', () => {
    expect(sumarDiasHabiles(HOY, 0)).toBe(HOY);
  });
});

describe('fechaMinimaEntrega', () => {
  it('should_use_farthest_vehicle_when_request_has_several', () => {
    expect(fechaMinimaEntrega([LONQUEN, ANTOFAGASTA, VINA], TORQUEMADA, ZONAS, HOY)).toEqual({
      fecha: '2026-12-29',
      detalle: 'Norte → Centro: 10 días hábiles',
    });
  });

  it('should_use_two_days_between_branches_of_the_same_zone', () => {
    expect(fechaMinimaEntrega([TORQUEMADA], VINA, ZONAS, HOY)).toEqual({
      fecha: '2026-12-17',
      detalle: 'dentro de la zona Centro: 2 días hábiles',
    });
  });

  it('should_ignore_vehicles_already_at_destination', () => {
    expect(fechaMinimaEntrega([VINA], VINA, ZONAS, HOY)).toBeNull();
    expect(fechaMinimaEntrega([VINA, SANTIAGO], VINA, ZONAS, HOY)?.detalle).toBe('Santiago → Centro: 5 días hábiles');
  });

  it('should_return_null_when_there_is_no_zone_or_no_vehicles', () => {
    expect(fechaMinimaEntrega([SIN_ZONA], VINA, ZONAS, HOY)).toBeNull();
    expect(fechaMinimaEntrega([VINA], SIN_ZONA, ZONAS, HOY)).toBeNull();
    expect(fechaMinimaEntrega([], VINA, ZONAS, HOY)).toBeNull();
    expect(fechaMinimaEntrega([VINA], null, ZONAS, HOY)).toBeNull();
  });
});

describe('errorFechaMinimaEntrega', () => {
  const minima = { fecha: '2026-12-24', detalle: 'Sur → Centro: 7 días hábiles' };

  it('should_reject_date_before_minimum', () => {
    expect(errorFechaMinimaEntrega('2026-12-23', minima)).toMatch(/no puede ser anterior al 24\/12\/2026.*Sur → Centro/);
  });

  it('should_accept_minimum_date_or_later_and_when_there_is_no_minimum', () => {
    expect(errorFechaMinimaEntrega('2026-12-24', minima)).toBeNull();
    expect(errorFechaMinimaEntrega('2026-12-24T00:00:00Z', minima)).toBeNull();
    expect(errorFechaMinimaEntrega('2026-12-16', null)).toBeNull();
  });
});
