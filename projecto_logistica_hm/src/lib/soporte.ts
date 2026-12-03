/**
 * Contacto de soporte de la plataforma.
 *
 * El correo se configura con la variable de entorno `NEXT_PUBLIC_SOPORTE_EMAIL`.
 * Es pública porque el mensaje también se muestra en la página de login, que
 * es un componente de cliente (Next.js la incorpora al compilar).
 */
export function getSoporteEmail(): string | null {
  const email = process.env.NEXT_PUBLIC_SOPORTE_EMAIL?.trim();
  return email ? email : null;
}

/**
 * Mensaje para una cuenta desactivada por el administrador. Indica a quién
 * escribir para consultas o para reactivarla.
 */
export function mensajeCuentaDesactivada(): string {
  const email = getSoporteEmail();
  const contacto = email
    ? `escribe a un encargado de la plataforma a ${email}`
    : 'contacta a un encargado de la plataforma';
  return `Tu cuenta fue desactivada. Para consultas o para volver a activarla, ${contacto}.`;
}

/**
 * Mensaje al terminar el registro (fase F, R17). La cuenta queda activa como
 * ejecutivo, pero debe confirmar el correo antes de ingresar (2026-12-03); si el
 * rol o la sucursal no corresponden, el administrador los cambia.
 */
/** Administrador a quien escribir si el rol o la sucursal del registro no corresponden. */
export const CORREO_ADMIN_REGISTRO = 'jcarvajal@hmotores.cl';

export function mensajeRegistroPorConfirmar(sucursal: string | null, correo: string): string {
  const donde = sucursal ? ` en la sucursal ${sucursal}` : '';
  const contacto = `envía un correo al administrador a ${CORREO_ADMIN_REGISTRO}`;
  return (
    `Tu cuenta quedó creada con el perfil Ejecutivo (vendedor)${donde}. ` +
    `Te enviamos un correo a ${correo}: abre el enlace para confirmarlo antes de ingresar. ` +
    `Si este no es tu rol o tu sucursal, ${contacto}.`
  );
}
