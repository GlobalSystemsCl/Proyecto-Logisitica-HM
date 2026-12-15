/**
 * Número de guía de despacho (R15, pedido del cliente del 2026-11-03).
 *
 * Antes de despachar, Logística ingresa la guía; sin guía no se despacha. La
 * misma guía puede llevar varios vehículos. Se registra en `guia_despacho` con el
 * camión y el conductor (2026-12-15) y se copia en
 * `solicitud_vehiculo.numero_guia` o `traslado_interno_vehiculo.numero_guia`.
 *
 * Funciones puras: no tocan la BD ni React.
 */

/** Debe coincidir con el check de la migración 20261111120000. */
export const MAX_LARGO_GUIA = 40;

/** Guía sin espacios en los extremos y con espacios internos simples. */
export function normalizarGuia(valor: string | null | undefined): string {
  return (valor ?? '').trim().replace(/\s+/g, ' ');
}

/** Error del número de guía de un despacho, o `null` si sirve. */
export function errorNumeroGuia(valor: string | null | undefined): string | null {
  const guia = normalizarGuia(valor);
  if (!guia) return 'Indica el número de guía: no se puede despachar sin guía.';
  if (guia.length > MAX_LARGO_GUIA) return `El número de guía no puede superar los ${MAX_LARGO_GUIA} caracteres.`;
  return null;
}

/** Guías distintas de un grupo de vehículos, para mostrar: "1001, 1002" o "". */
export function guiasTexto(vehiculos: Array<{ numero_guia?: string | null }>): string {
  return [...new Set(vehiculos.map((v) => normalizarGuia(v.numero_guia)).filter(Boolean))].join(', ');
}
