import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enlaceConfirmacion,
  esErrorCorreoSinConfirmar,
  esTipoConfirmacion,
  tipoVerificacion,
} from '@/lib/confirmacionCorreo';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('esTipoConfirmacion', () => {
  it('should_accept_link_types_that_confirm_the_email', () => {
    expect(esTipoConfirmacion('signup')).toBe(true);
    expect(esTipoConfirmacion('magiclink')).toBe(true);
    expect(esTipoConfirmacion('email')).toBe(true);
  });

  it('should_reject_recovery_and_empty_types', () => {
    expect(esTipoConfirmacion('recovery')).toBe(false);
    expect(esTipoConfirmacion(null)).toBe(false);
  });
});

describe('tipoVerificacion', () => {
  it('should_use_type_returned_by_supabase_when_it_confirms_email', () => {
    expect(tipoVerificacion('signup', 'magiclink')).toBe('signup');
  });

  it('should_fall_back_to_requested_type_when_value_is_missing_or_unrelated', () => {
    expect(tipoVerificacion(undefined, 'magiclink')).toBe('magiclink');
    expect(tipoVerificacion('recovery', 'signup')).toBe('signup');
  });
});

describe('enlaceConfirmacion', () => {
  it('should_point_to_callback_with_token_type_and_dashboard', () => {
    expect(enlaceConfirmacion('https://app.test/', 'abc', 'signup')).toBe(
      'https://app.test/auth/callback?token_hash=abc&type=signup&next=%2Fdashboard'
    );
  });
});

describe('esErrorCorreoSinConfirmar', () => {
  it('should_detect_error_by_code_or_message', () => {
    expect(esErrorCorreoSinConfirmar({ code: 'email_not_confirmed' })).toBe(true);
    expect(esErrorCorreoSinConfirmar({ message: 'Email not confirmed' })).toBe(true);
  });

  it('should_ignore_other_errors_and_null', () => {
    expect(esErrorCorreoSinConfirmar({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe(false);
    expect(esErrorCorreoSinConfirmar(null)).toBe(false);
  });
});
