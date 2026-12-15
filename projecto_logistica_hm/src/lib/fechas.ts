const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Zona horaria en que se muestran las fechas con hora (registros del sistema). */
export const ZONA_HORARIA = 'America/Santiago';

/**
 * Día de hoy (`YYYY-MM-DD`) en la hora de Chile, sin importar la zona horaria
 * del equipo: el servidor corre en UTC y de noche ya está en el día siguiente.
 */
export function hoyISO(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ahora);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

export function esFechaAnteriorAHoy(fecha: string | null | undefined): boolean {
  if (!fecha) return false;
  const iso = fecha.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return iso < hoyISO();
}

/**
 * Día, mes y año a mostrar. Hay dos tipos de valores:
 *  - fechas sin hora (fecha límite, despacho programado): se guardan como
 *    medianoche UTC o "YYYY-MM-DD" y se leen en UTC para no correrlas un día;
 *  - fechas con hora (creación, recepción, historial): se muestran en la hora
 *    de Chile, para que lo ocurrido después de las 21:00 no aparezca al día
 *    siguiente.
 */
export function partesFecha(iso: string): { dia: number; mes: number; anio: number } | null {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const sinHora =
    /^\d{4}-\d{2}-\d{2}$/.test(iso.trim()) ||
    (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0);
  if (sinHora) {
    return { dia: d.getUTCDate(), mes: d.getUTCMonth() + 1, anio: d.getUTCFullYear() };
  }
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(d);
  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value);
  return { dia: valor('day'), mes: valor('month'), anio: valor('year') };
}

export function formatFecha(iso: string | null | undefined): string {
  if (!iso) return '—';
  const p = partesFecha(iso);
  if (!p) return '—';
  // QA #13: día con dos dígitos (05/11/2026), igual que el resto de las fechas.
  return `${String(p.dia).padStart(2, '0')}/${String(p.mes).padStart(2, '0')}/${p.anio}`;
}

/**
 * Fecha y hora en la hora de Chile ("14/10/2026 22:47"), para los momentos
 * reales del flujo (salida del despacho, recepción, entrega). Si el valor no
 * trae hora (medianoche UTC o "YYYY-MM-DD"), devuelve solo la fecha.
 */
export function formatFechaHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const fecha = formatFecha(iso);
  const sinHora =
    /^\d{4}-\d{2}-\d{2}$/.test(iso.trim()) ||
    (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0);
  if (sinHora) return fecha;
  const hora = new Intl.DateTimeFormat('es-CL', {
    timeZone: ZONA_HORARIA,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  return `${fecha} ${hora}`;
}

export function formatFechaLarga(iso: string | null | undefined): string {
  if (!iso) return '—';
  const p = partesFecha(iso);
  if (!p) return '—';
  return `${p.dia} de ${MESES[p.mes - 1]} de ${p.anio}`;
}
