/**
 * Semáforo de la fecha límite de entrega por día calendario: el mismo día de
 * la fecha límite todavía está a tiempo. Fechas `YYYY-MM-DD` (o ISO).
 */
export function semaforoFechaLimite(fechaLimite: string | null | undefined, hoy: string): 'normal' | 'proxima' | 'atrasada' {
  if (!fechaLimite) return 'normal';
  const limite = fechaLimite.slice(0, 10);
  const dias = (Date.parse(`${limite}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000;
  if (dias < 0) return 'atrasada';
  return dias <= 2 ? 'proxima' : 'normal';
}
