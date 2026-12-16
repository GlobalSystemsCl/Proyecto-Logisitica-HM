import { AuthService } from '@/services/auth.service';
import { SolicitudesService, type SolicitudMinima } from '@/services/solicitudes.service';
import { OrganizacionService } from '@/services/organizacion.service';
import { ErrorUsuario } from '@/lib/errores';
import type { UserProfile, UserRole } from '@/types/auth.types';

/**
 * Guards de autorización para Server Actions (brechas 004, 006, 008 y 009).
 *
 * Las Server Actions son endpoints POST públicos: cada una debe validar sesión,
 * estado de la cuenta, rol y, cuando opera sobre una solicitud, que el usuario
 * tenga alcance sobre ella. Antes cada action lo hacía a mano (o no lo hacía).
 */

export const MENSAJE_SESION_INVALIDA = 'Sesión inválida o usuario inactivo.';
export const MENSAJE_CAMBIO_CLAVE = 'Debes establecer una nueva contraseña antes de continuar.';
export const MENSAJE_SIN_ACCESO_SOLICITUD = 'No tienes acceso a esta solicitud.';

/** Perfil autenticado, activo, aprobado y sin contraseña temporal pendiente. */
export async function requireProfile(): Promise<UserProfile> {
  const profile = await AuthService.getCurrentUserProfile();
  if (!profile || !profile.activo || profile.aprobado === false) {
    throw new ErrorUsuario(MENSAJE_SESION_INVALIDA);
  }
  if (profile.requiere_cambio_clave) {
    throw new ErrorUsuario(MENSAJE_CAMBIO_CLAVE);
  }
  return profile;
}

export function requireRole(profile: UserProfile, roles: UserRole[], mensaje?: string): void {
  if (!roles.includes(profile.rol)) {
    throw new ErrorUsuario(mensaje ?? 'No tienes permisos para realizar esta acción.');
  }
}

/** Sucursales del usuario: la principal más las que encabeza como encargado. */
export function sucursalesDelPerfil(profile: UserProfile): number[] {
  const ids = new Set<number>();
  if (typeof profile.sucursal_id === 'number') ids.add(profile.sucursal_id);
  (profile.sucursales || []).forEach((s) => {
    if (typeof s.id === 'number') ids.add(s.id);
  });
  return Array.from(ids);
}

/**
 * Regla de visibilidad de una solicitud. Es la misma de
 * `SolicitudesService.getSolicitudesFiltradas`, más los participantes directos:
 *   - administrador: todas
 *   - participante (ejecutivo, jefe o logística asignados): la suya
 *   - jefe_local: sucursal origen o destino entre sus sucursales
 *   - logistica: en sus zonas, la sucursal que pide o la de salida del vehículo
 *
 * `zonasIds`: zonas de esas sucursales (solo se usan para logística).
 */
export function puedeAccederSolicitud(
  profile: UserProfile,
  solicitud: Pick<SolicitudMinima, 'sucursal' | 'sucursal_destino' | 'ejecutivo_id' | 'jefe_local_id' | 'logistica_id'>,
  zonasIds: Array<number | null>
): boolean {
  if (profile.rol === 'administrador') return true;

  if (profile.rol === 'ejecutivo') {
    return solicitud.ejecutivo_id === profile.id;
  }

  if (solicitud.jefe_local_id === profile.id || solicitud.logistica_id === profile.id) {
    return true;
  }

  if (profile.rol === 'jefe_local') {
    const propias = sucursalesDelPerfil(profile);
    return (
      propias.includes(solicitud.sucursal) ||
      (solicitud.sucursal_destino !== null && propias.includes(solicitud.sucursal_destino))
    );
  }

  if (profile.rol === 'logistica') {
    return (profile.zonas || []).some((z) => zonasIds.includes(z.id));
  }

  return false;
}

/**
 * Carga la solicitud y verifica que el usuario tenga alcance sobre ella.
 * Lanza `ErrorUsuario` si no existe o no tiene acceso; no distingue ambos
 * casos hacia afuera para no confirmar la existencia de IDs ajenos.
 */
export async function requireSolicitudAccess(
  profile: UserProfile,
  solicitudId: string
): Promise<SolicitudMinima> {
  if (!solicitudId) throw new ErrorUsuario('Solicitud inválida.');

  const solicitud = await SolicitudesService.getSolicitudById(solicitudId);
  if (!solicitud) throw new ErrorUsuario(MENSAJE_SIN_ACCESO_SOLICITUD);

  const zonas: Array<number | null> = [];
  if (profile.rol === 'logistica') {
    const origenes = await SolicitudesService.getSucursalesOrigen(solicitudId);
    const sucursales = await Promise.all(
      [...new Set([solicitud.sucursal, ...origenes])].map((id) => OrganizacionService.getBranch(id))
    );
    zonas.push(...sucursales.map((s) => s?.zona_id ?? null));
  }

  if (!puedeAccederSolicitud(profile, solicitud, zonas)) {
    throw new ErrorUsuario(MENSAJE_SIN_ACCESO_SOLICITUD);
  }
  return solicitud;
}

/**
 * Acceso para **consultar** una solicitud. Además de quienes pueden actuar
 * sobre ella, incluye al jefe de local de la sucursal desde la que sale el
 * vehículo: recibe los avisos del traslado y debe poder abrirla
 * (2026-12-15). `soloLectura` indica que no puede actuar. Toda acción que
 * escriba sigue usando `requireSolicitudAccess`.
 */
export async function requireSolicitudLectura(
  profile: UserProfile,
  solicitudId: string
): Promise<{ solicitud: SolicitudMinima; soloLectura: boolean }> {
  try {
    return { solicitud: await requireSolicitudAccess(profile, solicitudId), soloLectura: false };
  } catch (err) {
    if (profile.rol !== 'jefe_local' || !solicitudId) throw err;
    const propias = sucursalesDelPerfil(profile);
    const origenes = await SolicitudesService.getSucursalesOrigen(solicitudId);
    if (!origenes.some((id) => propias.includes(id))) throw err;
    const solicitud = await SolicitudesService.getSolicitudById(solicitudId);
    if (!solicitud) throw err;
    return { solicitud, soloLectura: true };
  }
}

/** Igual que `requireSolicitudLectura`, partiendo de un documento (descargarlo). */
export async function requireDocumentoLectura(profile: UserProfile, documentoId: string): Promise<void> {
  if (!documentoId) throw new ErrorUsuario('Documento inválido.');
  const solicitudId = await SolicitudesService.getSolicitudIdDeDocumento(documentoId);
  if (!solicitudId) throw new ErrorUsuario('Documento no encontrado.');
  await requireSolicitudLectura(profile, solicitudId);
}

/** Igual que `requireSolicitudAccess`, partiendo de un documento. */
export async function requireDocumentoAccess(
  profile: UserProfile,
  documentoId: string
): Promise<SolicitudMinima> {
  if (!documentoId) throw new ErrorUsuario('Documento inválido.');
  const solicitudId = await SolicitudesService.getSolicitudIdDeDocumento(documentoId);
  if (!solicitudId) throw new ErrorUsuario('Documento no encontrado.');
  return requireSolicitudAccess(profile, solicitudId);
}

/** Igual que `requireSolicitudAccess`, partiendo de un vínculo solicitud_vehiculo. */
export async function requireSolicitudVehiculoAccess(
  profile: UserProfile,
  solicitudVehiculoId: string
): Promise<SolicitudMinima> {
  if (!solicitudVehiculoId) throw new ErrorUsuario('Reserva inválida.');
  const solicitudId = await SolicitudesService.getSolicitudIdDeReserva(solicitudVehiculoId);
  if (!solicitudId) throw new ErrorUsuario('Reserva no encontrada.');
  return requireSolicitudAccess(profile, solicitudId);
}
