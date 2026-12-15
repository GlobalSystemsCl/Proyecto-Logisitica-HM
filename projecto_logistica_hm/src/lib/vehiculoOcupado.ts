/**
 * Aviso al intentar pedir un vehículo que ya está en una solicitud o en un
 * traslado interno (punto 8, 2026-12-15): solo informa, con su número, el vehículo y el
 * correo de los administradores para pedirlo con urgencia. Función pura.
 */
export function mensajeVehiculoOcupado(
  vehiculo: { chasis: string; marca?: string | null; modelo?: string | null; solicitud_ocupante?: string | null; traslado_ocupante?: string | null },
  correosAdministradores: string[]
): string {
  const modelo = [vehiculo.marca, vehiculo.modelo].map((t) => (t ?? '').trim()).filter(Boolean).join(' ');
  const correos = correosAdministradores.map((c) => c.trim()).filter(Boolean);
  const enTraslado = !vehiculo.solicitud_ocupante && !!vehiculo.traslado_ocupante;
  return [
    `Este vehículo está en ${enTraslado ? 'un traslado interno' : 'una solicitud'}. Si necesitas utilizarlo con urgencia, contacta a un administrador del sistema.`,
    '',
    enTraslado ? `Traslado interno: ${vehiculo.traslado_ocupante}` : `ID de solicitud: ${vehiculo.solicitud_ocupante || 'no disponible'}`,
    `VIN del vehículo: ${vehiculo.chasis}${modelo ? ` · ${modelo}` : ''}`,
    `Administrador: ${correos.length > 0 ? correos.join(', ') : 'no hay administradores activos'}`,
  ].join('\n');
}
