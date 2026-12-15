import { describe, expect, it } from 'vitest';
import { CLAVE_TEMA, normalizarTema, SCRIPT_TEMA_INICIAL, temaContrario } from '@/lib/tema';

describe('normalizarTema', () => {
  it('should_return_dark_when_value_is_dark', () => {
    expect(normalizarTema('dark')).toBe('dark');
  });

  it('should_return_light_when_value_is_missing_or_unknown', () => {
    for (const valor of [null, undefined, '', 'light', 'DARK', 'otro']) {
      expect(normalizarTema(valor)).toBe('light');
    }
  });
});

describe('temaContrario', () => {
  it('should_toggle_when_called', () => {
    expect(temaContrario('light')).toBe('dark');
    expect(temaContrario('dark')).toBe('light');
  });
});

describe('SCRIPT_TEMA_INICIAL', () => {
  const ejecutar = (localStorage: { getItem: (clave: string) => string | null }) => {
    const document = { documentElement: { dataset: {} as Record<string, string> } };
    new Function('localStorage', 'document', SCRIPT_TEMA_INICIAL)(localStorage, document);
    return document.documentElement.dataset.theme;
  };

  it('should_apply_dark_when_it_is_saved', () => {
    expect(ejecutar({ getItem: (clave) => (clave === CLAVE_TEMA ? 'dark' : null) })).toBe('dark');
  });

  it('should_keep_light_when_nothing_is_saved', () => {
    expect(ejecutar({ getItem: () => null })).toBeUndefined();
  });

  it('should_not_throw_when_storage_is_blocked', () => {
    expect(() =>
      ejecutar({
        getItem: () => {
          throw new Error('bloqueado');
        },
      })
    ).not.toThrow();
  });
});
