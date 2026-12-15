/**
 * Aviso al intentar pedir un vehículo que ya está en una solicitud (punto 8,
 * 2026-12-15): solo informa, con el número de la solicitud, el vehículo y el
 * correo de los administradores para pedirlo con urgencia. Función pura.
 */
export function mensajeVehiculoOcupado(
  vehiculo: { chasis: string; marca?: string | null; modelo?: string | null; solicitud_ocupante?: string | null },
  correosAdministradores: string[]
): string {
  const modelo = [vehiculo.marca, vehiculo.modelo].map((t) => (t ?? '').trim()).filter(Boolean).join(' ');
  const correos = correosAdministradores.map((c) => c.trim()).filter(Boolean);
  return [
    'Este vehículo está en una solicitud. Si necesitas utilizarlo con urgencia, contacta a un administrador del sistema.',
    '',
    `ID de solicitud: ${vehiculo.solicitud_ocupante || 'no disponible'}`,
    `VIN del vehículo: ${vehiculo.chasis}${modelo ? ` · ${modelo}` : ''}`,
    `Administrador: ${correos.length > 0 ? correos.join(', ') : 'no hay administradores activos'}`,
  ].join('\n');
}
