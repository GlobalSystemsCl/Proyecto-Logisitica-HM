import { describe, expect, it } from 'vitest';
import {
  errorFechaMinimaEntrega,
  fechaMinimaEntrega,
  plazoEntreSucursales,
  puntoDeSucursal,
  sumarDiasHabiles,
  textoPlazo,
} from '@/lib/tiemposTraslado';

// 2026-12-15 es martes.
const HOY = '2026-12-15';
const TORQUEMADA_ACOPIO = 410;
const LONQUEN_ACOPIO = 409;
const VINA_15_NORTE = 101;
const TALCA = 126;
const MALL_ALAMEDA = 112;
const ANTOFAGASTA = 123;

describe('puntoDeSucursal', () => {
  it('should_map_branch_ids_to_route_points', () => {
    expect(puntoDeSucursal(410)).toBe('TORQUEMADA');
    expect(puntoDeSucursal(119)).toBe('LONQUEN');
    expect(puntoDeSucursal(101)).toBe('V_REGION');
    expect(puntoDeSucursal(139)).toBe('LINARES');
  });

  it('should_return_null_when_branch_is_unknown_or_missing', () => {
    expect(puntoDeSucursal(9999)).toBeNull();
    expect(puntoDeSucursal(null)).toBeNull();
  });
});

describe('plazoEntreSucursales', () => {
  it('should_return_route_days_when_route_is_defined', () => {
    expect(plazoEntreSucursales(TORQUEMADA_ACOPIO, VINA_15_NORTE)).toEqual({ minDias: 1, maxDias: 2 });
    expect(plazoEntreSucursales(MALL_ALAMEDA, ANTOFAGASTA)).toEqual({ minDias: 10, maxDias: 10 });
    expect(plazoEntreSucursales(TALCA, ANTOFAGASTA)).toEqual({ minDias: 10, maxDias: 10 });
    expect(plazoEntreSucursales(ANTOFAGASTA, TALCA)).toEqual({ minDias: 10, maxDias: 10 });
  });

  it('should_be_one_way_when_reverse_route_is_not_defined', () => {
    expect(plazoEntreSucursales(VINA_15_NORTE, TORQUEMADA_ACOPIO)).toBeNull();
  });

  it('should_return_null_for_same_branch_or_unknown_branch', () => {
    expect(plazoEntreSucursales(TALCA, TALCA)).toBeNull();
    expect(plazoEntreSucursales(9999, TALCA)).toBeNull();
    expect(plazoEntreSucursales(null, TALCA)).toBeNull();
  });
});

describe('textoPlazo', () => {
  it('should_describe_route_range_and_note', () => {
    expect(textoPlazo(TORQUEMADA_ACOPIO, TALCA, { minDias: 5, maxDias: 7, nota: 'consolidación de carga' })).toBe(
      'Torquemada → Talca: 5 a 7 días hábiles (consolidación de carga)'
    );
  });

  it('should_show_single_number_when_min_equals_max', () => {
    expect(textoPlazo(MALL_ALAMEDA, ANTOFAGASTA, { minDias: 10, maxDias: 10 })).toBe('Santiago → Antofagasta: 10 días hábiles');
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
    const r = fechaMinimaEntrega([LONQUEN_ACOPIO, ANTOFAGASTA], MALL_ALAMEDA, HOY);
    expect(r).toEqual({ fecha: '2026-12-29', detalle: 'Antofagasta → Santiago: 10 días hábiles' });
  });

  it('should_return_null_when_no_route_has_defined_days', () => {
    expect(fechaMinimaEntrega([VINA_15_NORTE, MALL_ALAMEDA], MALL_ALAMEDA, HOY)).toBeNull();
    expect(fechaMinimaEntrega([], MALL_ALAMEDA, HOY)).toBeNull();
    expect(fechaMinimaEntrega([TORQUEMADA_ACOPIO], null, HOY)).toBeNull();
  });
});

describe('errorFechaMinimaEntrega', () => {
  const minima = { fecha: '2026-12-24', detalle: 'Torquemada → Talca: 5 a 7 días hábiles' };

  it('should_reject_date_before_minimum', () => {
    expect(errorFechaMinimaEntrega('2026-12-23', minima)).toMatch(/no puede ser anterior al 24\/12\/2026.*Torquemada → Talca/);
  });

  it('should_accept_minimum_date_or_later_and_when_there_is_no_minimum', () => {
    expect(errorFechaMinimaEntrega('2026-12-24', minima)).toBeNull();
    expect(errorFechaMinimaEntrega('2026-12-24T00:00:00Z', minima)).toBeNull();
    expect(errorFechaMinimaEntrega('2026-12-16', null)).toBeNull();
  });
});
