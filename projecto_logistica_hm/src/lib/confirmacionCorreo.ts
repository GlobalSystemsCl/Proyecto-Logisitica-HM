import type { EmailOtpType } from '@supabase/supabase-js';

/**
 * Confirmación del correo al registrarse (2026-12-03).
 *
 * La cuenta del registro se crea sin confirmar y no puede ingresar hasta abrir
 * el enlace que se le envía con Brevo (el SMTP de Supabase no entrega). El
 * enlace lleva `token_hash` al callback (`verifyOtp`), igual que la
 * recuperación de clave. Si vence, al intentar ingresar se envía otro.
 *
 * Funciones puras: no tocan la BD ni la red.
 */

/** Tipos de enlace de Supabase que sirven para confirmar el correo. */
export const TIPOS_CONFIRMACION: readonly EmailOtpType[] = ['signup', 'magiclink', 'email'];

export const MENSAJE_CORREO_SIN_CONFIRMAR =
  'Tu correo aún no está confirmado. Te enviamos un nuevo enlace: ábrelo desde tu correo y vuelve a ingresar.';

export const MENSAJE_CONFIRMACION_EXPIRADA =
  'El enlace de confirmación expiró o ya se usó. Ingresa con tu correo y contraseña: si tu cuenta aún no está confirmada, te enviaremos uno nuevo.';

export function esTipoConfirmacion(tipo: string | null | undefined): boolean {
  return (TIPOS_CONFIRMACION as readonly string[]).includes(tipo ?? '');
}

/** Tipo que devolvió Supabase para el enlace; si no es de confirmación, `porDefecto`. */
export function tipoVerificacion(valor: unknown, porDefecto: EmailOtpType): EmailOtpType {
  return typeof valor === 'string' && esTipoConfirmacion(valor) ? (valor as EmailOtpType) : porDefecto;
}

/** Enlace al callback, que confirma el correo y deja la sesión iniciada en el panel. */
export function enlaceConfirmacion(appUrl: string, tokenHash: string, tipo: EmailOtpType): string {
  const params = new URLSearchParams({ token_hash: tokenHash, type: tipo, next: '/dashboard' });
  return `${appUrl.replace(/\/+$/, '')}/auth/callback?${params.toString()}`;
}

/** Error de Supabase Auth al ingresar con un correo sin confirmar. */
export function esErrorCorreoSinConfirmar(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === 'email_not_confirmed' || /email not confirmed/i.test(error.message ?? '');
}
