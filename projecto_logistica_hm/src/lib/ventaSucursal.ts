import type { EstadoSolicitud, TipoSolicitud } from '@/types/sucursal.types';

/**
 * R1 (2026-11-11): venta de un vehículo que ya está en la sucursal del
 * vendedor. No hay traslado ni pasa por Logística: al aprobarla queda lista
 * para entregar al cliente. Funciones puras.
 */

export type ClaseVenta = 'sin_traslado' | 'con_traslado';

/**
 * Clasifica una solicitud por la ubicación de su vehículo respecto del
 * destino. Solo las ventas con destino pueden ser "sin traslado": un evento
 * siempre lleva el vehículo a la dirección del evento.
 */
export function clasificarVenta(
  tipo: TipoSolicitud,
  destino: number | null | undefined,
  ubicacion: number | null | undefined
): ClaseVenta {
  return tipo === 'venta' && !!destino && ubicacion === destino ? 'sin_traslado' : 'con_traslado';
}

/** Estado al aprobar: una venta sin traslado queda lista para entregar (`entregada`). */
export function estadoAlAprobar(sinTraslado: boolean): Extract<EstadoSolicitud, 'aprobada' | 'entregada'> {
  return sinTraslado ? 'entregada' : 'aprobada';
}

/**
 * Error al cambiar el vehículo de una solicitud ya creada, o null si el nuevo
 * mantiene su clase: en una sin traslado debe estar en el destino; en una con
 * traslado, no.
 */
export function errorCambiarVehiculo(
  sinTraslado: boolean,
  tipo: TipoSolicitud,
  destino: number | null | undefined,
  ubicacion: number | null | undefined
): string | null {
  const nuevaSinTraslado = clasificarVenta(tipo, destino, ubicacion) === 'sin_traslado';
  if (sinTraslado && !nuevaSinTraslado) {
    return 'Esta venta no requiere traslado: el vehículo nuevo debe estar en la sucursal de destino. Para pedir uno de otra sucursal, crea otra solicitud.';
  }
  if (!sinTraslado && nuevaSinTraslado) {
    return 'Ese vehículo ya está en la sucursal de destino y no requiere traslado: crea otra solicitud para él.';
  }
  return null;
}

/** Mensaje al crear la solicitud. */
export function mensajeSolicitudCreada(creadaPorJefe: boolean, sinTraslado: boolean): string {
  if (creadaPorJefe) {
    return sinTraslado
      ? 'Solicitud creada y aprobada. El vehículo ya está en la sucursal: no requiere traslado y queda lista para entregar al cliente.'
      : 'Solicitud creada y aprobada automáticamente.';
  }
  return sinTraslado
    ? 'Solicitud creada. El vehículo ya está en tu sucursal: al aprobarla el Jefe de Local, quedará lista para entregar (sin traslado).'
    : 'Solicitud creada. Pendiente de aprobación por el Jefe de Local.';
}

/** Mensaje al aprobar la solicitud. */
export function mensajeSolicitudAprobada(sinTraslado: boolean): string {
  return sinTraslado
    ? 'Solicitud aprobada. El vehículo ya está en la sucursal: queda lista para entregar al cliente, sin traslado.'
    : 'Solicitud aprobada exitosamente.';
}
