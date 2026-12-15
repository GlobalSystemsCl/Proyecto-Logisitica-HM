import { describe, expect, it } from 'vitest';
import { semaforoFechaLimite } from '@/lib/atraso';

describe('semaforoFechaLimite', () => {
  it('should_not_be_late_on_the_deadline_day', () => {
    expect(semaforoFechaLimite('2026-12-15T00:00:00Z', '2026-12-15')).toBe('proxima');
    expect(semaforoFechaLimite('2026-12-14T00:00:00Z', '2026-12-15')).toBe('atrasada');
  });

  it('should_be_normal_when_more_than_two_days_remain_or_without_deadline', () => {
    expect(semaforoFechaLimite('2026-12-17', '2026-12-15')).toBe('proxima');
    expect(semaforoFechaLimite('2026-12-18', '2026-12-15')).toBe('normal');
    expect(semaforoFechaLimite(null, '2026-12-15')).toBe('normal');
  });
});
