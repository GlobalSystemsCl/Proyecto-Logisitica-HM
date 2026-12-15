import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esFechaAnteriorAHoy, formatFecha, formatFechaHora, formatFechaLarga, hoyISO, partesFecha } from '@/lib/fechas';

const HOY = '2026-01-15T12:00:00Z';

describe('fechas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(HOY));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('hoyISO', () => {
    it('should_return_yyyy_mm_dd_format_when_called', () => {
      expect(hoyISO()).toBe('2026-01-15');
    });

    it('should_pad_month_and_day_with_single_digit_values', () => {
      vi.setSystemTime(new Date('2026-03-07T08:30:00'));
      expect(hoyISO()).toBe('2026-03-07');
    });

    it('should_roll_over_month_boundary_correctly', () => {
      vi.setSystemTime(new Date('2026-12-31T23:59:59'));
      expect(hoyISO()).toBe('2026-12-31');
    });
  });

  describe('hoyISO en hora de Chile', () => {
    it('should_keep_chile_day_when_utc_is_already_tomorrow', () => {
      // Verano (UTC-3): 21:30 en Chile. Invierno (UTC-4): 20:30.
      expect(hoyISO(new Date('2026-12-16T00:30:00Z'))).toBe('2026-12-15');
      expect(hoyISO(new Date('2026-07-16T00:30:00Z'))).toBe('2026-07-15');
      expect(hoyISO(new Date('2026-12-16T03:00:00Z'))).toBe('2026-12-16');
    });

    it('should_accept_today_at_night_when_comparing_dates', () => {
      vi.setSystemTime(new Date('2026-12-16T01:00:00Z'));
      expect(esFechaAnteriorAHoy('2026-12-15')).toBe(false);
      expect(esFechaAnteriorAHoy('2026-12-14')).toBe(true);
    });
  });

  describe('esFechaAnteriorAHoy', () => {
    it('should_return_true_when_date_is_before_today', () => {
      expect(esFechaAnteriorAHoy('2026-01-14')).toBe(true);
    });

    it('should_return_false_when_date_is_today', () => {
      expect(esFechaAnteriorAHoy('2026-01-15')).toBe(false);
    });

    it('should_return_false_when_date_is_in_the_future', () => {
      expect(esFechaAnteriorAHoy('2026-01-16')).toBe(false);
    });

    it('should_return_false_when_date_is_null', () => {
      expect(esFechaAnteriorAHoy(null)).toBe(false);
    });

    it('should_return_false_when_date_is_undefined', () => {
      expect(esFechaAnteriorAHoy(undefined)).toBe(false);
    });

    it('should_return_false_when_date_is_empty_string', () => {
      expect(esFechaAnteriorAHoy('')).toBe(false);
    });

    it('should_return_false_when_date_format_is_invalid', () => {
      expect(esFechaAnteriorAHoy('15-01-2026')).toBe(false);
      expect(esFechaAnteriorAHoy('no-es-fecha')).toBe(false);
    });

    it('should_ignore_time_part_when_iso_datetime_is_provided', () => {
      expect(esFechaAnteriorAHoy('2026-01-14T23:59:59Z')).toBe(true);
      expect(esFechaAnteriorAHoy('2026-01-15T00:00:00Z')).toBe(false);
    });
  });

  describe('formatFecha', () => {
    it('should_format_iso_date_as_dd_mm_yyyy', () => {
      expect(formatFecha('2026-03-07T00:00:00Z')).toBe('07/03/2026');
    });

    it('should_pad_day_and_month_to_two_digits', () => {
      expect(formatFecha('2026-11-25T00:00:00Z')).toBe('25/11/2026');
    });

    it('should_return_dash_when_date_is_null', () => {
      expect(formatFecha(null)).toBe('—');
    });

    it('should_return_dash_when_date_is_undefined', () => {
      expect(formatFecha(undefined)).toBe('—');
    });

    it('should_return_dash_when_date_is_invalid', () => {
      expect(formatFecha('fecha-invalida')).toBe('—');
    });
  });

  describe('formatFecha con hora', () => {
    it('should_keep_utc_day_when_value_is_date_only_at_utc_midnight', () => {
      // Fecha límite guardada por la app: medianoche UTC.
      expect(formatFecha('2026-10-21T00:00:00+00:00')).toBe('21/10/2026');
    });

    it('should_keep_day_when_value_is_plain_yyyy_mm_dd', () => {
      expect(formatFecha('2026-10-21')).toBe('21/10/2026');
    });

    it('should_show_chile_day_when_timestamp_is_after_21h_local', () => {
      // 14/10 a las 22:47 en Chile (UTC-3) es 15/10 01:47 en UTC.
      expect(formatFecha('2026-10-15T01:47:00.000Z')).toBe('14/10/2026');
    });

    it('should_show_same_day_when_timestamp_is_during_chile_daytime', () => {
      expect(formatFecha('2026-10-14T15:00:00.000Z')).toBe('14/10/2026');
    });

    it('should_use_chile_day_in_long_format_for_timestamps', () => {
      expect(formatFechaLarga('2026-10-15T01:47:00.000Z')).toBe('14 de octubre de 2026');
    });
  });

  describe('partesFecha', () => {
    it('should_return_utc_parts_when_value_is_date_only', () => {
      expect(partesFecha('2026-03-07T00:00:00Z')).toEqual({ dia: 7, mes: 3, anio: 2026 });
    });

    it('should_return_chile_parts_when_value_has_time', () => {
      expect(partesFecha('2026-01-01T02:30:00.500Z')).toEqual({ dia: 31, mes: 12, anio: 2025 });
    });

    it('should_return_null_when_value_is_invalid', () => {
      expect(partesFecha('no-es-fecha')).toBeNull();
    });
  });

  describe('formatFechaLarga', () => {
    it('should_return_day_month_year_with_spanish_month_name', () => {
      expect(formatFechaLarga('2026-03-07T00:00:00Z')).toBe('7 de marzo de 2026');
    });

    it('should_use_correct_spanish_name_for_each_month', () => {
      const meses = [
        'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
        'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
      ];
      meses.forEach((mes, i) => {
        const iso = `2026-${String(i + 1).padStart(2, '0')}-15T00:00:00Z`;
        expect(formatFechaLarga(iso)).toBe(`15 de ${mes} de 2026`);
      });
    });

    it('should_return_dash_when_date_is_null', () => {
      expect(formatFechaLarga(null)).toBe('—');
    });

    it('should_return_dash_when_date_is_undefined', () => {
      expect(formatFechaLarga(undefined)).toBe('—');
    });

    it('should_return_dash_when_date_is_invalid', () => {
      expect(formatFechaLarga('fecha-invalida')).toBe('—');
    });
  });

  describe('formatFechaHora', () => {
    it('should_show_chile_date_and_time_when_value_has_time', () => {
      // 14/10 a las 22:47 en Chile (UTC-3) es 15/10 01:47 en UTC.
      expect(formatFechaHora('2026-10-15T01:47:00.000Z')).toBe('14/10/2026 22:47');
    });

    it('should_use_24_hour_clock_with_two_digits', () => {
      expect(formatFechaHora('2026-10-14T12:05:00.000Z')).toBe('14/10/2026 09:05');
    });

    it('should_return_only_the_date_when_value_has_no_time', () => {
      expect(formatFechaHora('2026-10-21')).toBe('21/10/2026');
      expect(formatFechaHora('2026-10-21T00:00:00Z')).toBe('21/10/2026');
    });

    it('should_return_dash_when_value_is_missing_or_invalid', () => {
      expect(formatFechaHora(null)).toBe('—');
      expect(formatFechaHora(undefined)).toBe('—');
      expect(formatFechaHora('no-es-fecha')).toBe('—');
    });
  });
});
