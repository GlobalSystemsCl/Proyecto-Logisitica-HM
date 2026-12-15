'use server';

import { SolicitudesService } from '@/services/solicitudes.service';
import { OrganizacionService } from '@/services/organizacion.service';
import { UsersService } from '@/services/users.service';
import { UserProfile, UsuarioDetalle } from '@/types/auth.types';
import { TipoSolicitud } from '@/types/solicitud.types';
import { esFechaAnteriorAHoy, formatFecha } from '@/lib/fechas';
import { revalidarSolicitudes } from '@/lib/rutas';
import { mensajeErrorUsuario } from '@/lib/errores';
import {
  requireDocumentoAccess,
  requireProfile,
  requireRole,
  requireSolicitudAccess,
  requireSolicitudVehiculoAccess,
} from '@/lib/auth/guards';
import type { DatosRecepcion } from '@/lib/recepcion';
import { NotificacionService } from '@/services/notificacion.service';
import { textoActor, type DatosCorreo } from '@/lib/notificaciones';
import type { EventoApp } from '@/lib/notificaciones-app';
import { enSegundoPlano } from '@/lib/segundoPlano';
import { ocultarContacto, puedeVerContacto } from '@/lib/auth/contacto';
import { MENSAJE_TRANSPORTE_REQUERIDO } from '@/services/transportista.service';
import { mensajeSolicitudAprobada, mensajeSolicitudCreada } from '@/lib/ventaSucursal';
import type { AsignacionTransporte } from '@/types/transportista.types';

/**
 * Dev 2 — Validación multi-sucursal del Jefe Local.
 *
 * Reemplaza la comparación `solicitud.sucursal === profile.sucursal_id`, que
 * solo miraba la sucursal PRINCIPAL e impedía gestionar las sucursales
 * adicionales. Ahora se consulta `OrganizacionService.usuarioTieneSucursal()`
 * (RPC `usuario_tiene_sucursal`, SECURITY DEFINER) que valida la sucursal
 * principal + las que el usuario encabeza como encargado (`sucursal.usuario_id`).
 *
 * Devuelve un mensaje de error, o `null` si tiene permiso.
 */
async function validarSucursalJefeLocal(
  profile: UserProfile,
  sucursalId: number
): Promise<string | null> {
  if (profile.rol === 'administrador') return null;

  if (profile.sucursal_id === null || profile.sucursal_id === undefined) {
    const tieneAlguna = await OrganizacionService.getUserAssignedBranches(profile.id);
    if (tieneAlguna.length === 0) {
      return 'No tienes ninguna sucursal asignada.';
    }
  }

  const ok = await OrganizacionService.usuarioTieneSucursal(profile.id, sucursalId);
  if (!ok) {
    return 'Solo puedes gestionar solicitudes de tus sucursales asignadas.';
  }
  return null;
}

/**
 * Avisa un cambio de estado de la solicitud después de responder al usuario:
 * notificación en la app y, en los hitos de R7, correo. Nunca bloquea ni
 * revierte la operación.
 */
function notificar(
  evento: EventoApp,
  solicitudId: string,
  actorId: string,
  extra?: Partial<DatosCorreo> | (() => Promise<Partial<DatosCorreo>>)
): void {
  enSegundoPlano(async () => {
    const datos = typeof extra === 'function' ? await extra() : extra;
    await NotificacionService.notificarSolicitud(evento, solicitudId, actorId, datos);
  });
}

export interface CreateSolicitudData {
  sucursal: string;
  tipo_solicitud: TipoSolicitud;
  fecha_limite?: string;
  /** Cada solicitud lleva un solo vehículo. */
  vehiculo_id?: string;
  sucursal_destino?: string;
  direccion_evento?: string;
  titulo_evento?: string;
  ejecutivo_id?: string;
  observacion?: string;
}

export async function createSolicitudAction(data: CreateSolicitudData) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'ejecutivo' && profile.rol !== 'jefe_local' && profile.rol !== 'administrador') {
      return { success: false, error: 'No tienes permisos para crear solicitudes.' };
    }

    const sucursal = Number(data.sucursal);
    if (!Number.isInteger(sucursal) || sucursal <= 0) {
      return { success: false, error: 'Debes seleccionar la sucursal de origen.' };
    }

    if (data.tipo_solicitud !== 'evento' && data.tipo_solicitud !== 'venta') {
      return { success: false, error: 'Tipo de solicitud inválido.' };
    }

    const fechaLimite = data.fecha_limite?.trim() || null;
    if (fechaLimite && isNaN(Date.parse(fechaLimite))) {
      return { success: false, error: 'La fecha límite de entrega propuesta no es válida.' };
    }
    if (fechaLimite && esFechaAnteriorAHoy(fechaLimite)) {
      return { success: false, error: 'La fecha límite de entrega propuesta no puede ser anterior al día de hoy.' };
    }
    if (!fechaLimite) {
      return { success: false, error: 'Debes indicar la fecha límite de entrega propuesta.' };
    }

    if (data.tipo_solicitud === 'venta') {
      const destino = Number(data.sucursal_destino);
      if (!Number.isInteger(destino) || destino <= 0) {
        return { success: false, error: 'Debes seleccionar una sucursal destino.' };
      }
      if (profile.rol === 'ejecutivo' && destino !== profile.sucursal_id) {
        return { success: false, error: 'Como ejecutivo, solo puedes pedir vehículos a tu propia sucursal.' };
      }
    }

    if (data.tipo_solicitud === 'evento') {
      if (!data.direccion_evento || data.direccion_evento.trim().length < 3) {
        return { success: false, error: 'La dirección del evento es obligatoria (mínimo 3 caracteres).' };
      }
      if (!data.titulo_evento || data.titulo_evento.trim().length < 3) {
        return { success: false, error: 'El título del evento es obligatorio (mínimo 3 caracteres).' };
      }
    }

    let ejecutivoId: string | null = null;

    if (profile.rol === 'ejecutivo') {
      if (sucursal !== profile.sucursal_id) {
        return { success: false, error: 'Como ejecutivo, solo puedes crear solicitudes en tu sucursal.' };
      }
      ejecutivoId = profile.id;
    } else if (profile.rol === 'jefe_local') {
      const errorSucursal = await validarSucursalJefeLocal(profile, sucursal);
      if (errorSucursal) return { success: false, error: errorSucursal };
      if (data.ejecutivo_id) {
        const errorDelegacion = await SolicitudesService.validarEjecutivoDelegable(
          data.ejecutivo_id,
          sucursal
        );
        if (errorDelegacion) return { success: false, error: errorDelegacion };
        ejecutivoId = data.ejecutivo_id;
      }
    }

    const jefeLocalId =
      profile.rol === 'jefe_local'
        ? profile.id
        : profile.rol === 'ejecutivo'
          ? await SolicitudesService.getJefeLocalDeSucursal(sucursal)
          : null;

    if (profile.rol === 'ejecutivo' && !jefeLocalId) {
      return {
        success: false,
        error: 'No hay un jefe de local asignado a tu sucursal: no se puede crear la solicitud.',
      };
    }

    const estadoInicial = profile.rol === 'jefe_local' ? 'aprobada' : 'pendiente_aprobacion';

    const vehiculoId = typeof data.vehiculo_id === 'string' ? data.vehiculo_id.trim() : '';

    if (!vehiculoId) {
      return { success: false, error: 'Debes seleccionar un vehículo: una solicitud no puede existir sin vehículo.' };
    }

    const result = await SolicitudesService.createSolicitud(
      {
        ejecutivo_id: ejecutivoId,
        jefe_local_id: jefeLocalId,
        estado: estadoInicial,
        sucursal,
        tipo_solicitud: data.tipo_solicitud,
        fecha_limite: fechaLimite,
        sucursal_destino: data.tipo_solicitud === 'venta' ? Number(data.sucursal_destino) : null,
        direccion_evento: data.tipo_solicitud === 'evento' ? data.direccion_evento?.trim() : null,
        titulo_evento: data.tipo_solicitud === 'evento' ? data.titulo_evento?.trim() : null,
        observacion: data.observacion?.trim() || null,
      },
      vehiculoId,
      profile.id
    );

    if (!result.success) {
      return { success: false, error: result.error || 'Error al crear la solicitud.' };
    }

    const sinTraslado = Boolean(result.solicitud?.sin_traslado);
    if (result.solicitud?.id) {
      notificar(
        estadoInicial === 'pendiente_aprobacion'
          ? 'solicitud_creada'
          : sinTraslado
            ? 'solicitud_lista_para_entregar'
            : 'solicitud_aprobada',
        result.solicitud.id,
        profile.id
      );
    }
    revalidarSolicitudes();
    return {
      success: true,
      solicitudId: result.solicitud?.id,
      message: mensajeSolicitudCreada(profile.rol === 'jefe_local', sinTraslado),
    };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function aprobarSolicitudAction(id: string, fecha: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'jefe_local' && profile.rol !== 'administrador') {
      return { success: false, error: 'Solo el Jefe de Local o un Administrador pueden aprobar.' };
    }

    if (!fecha || isNaN(Date.parse(fecha))) {
      return { success: false, error: 'La fecha límite de entrega propuesta no es válida.' };
    }
    if (esFechaAnteriorAHoy(fecha)) {
      return { success: false, error: 'La fecha límite de entrega propuesta no puede ser anterior al día de hoy.' };
    }

    const solicitud = await SolicitudesService.getSolicitudById(id);
    if (!solicitud) return { success: false, error: 'Solicitud no encontrada.' };

    if (profile.rol === 'jefe_local') {
      const errorSucursal = await validarSucursalJefeLocal(profile, solicitud.sucursal);
      if (errorSucursal) return { success: false, error: errorSucursal };
    }

    const result = await SolicitudesService.aprobarSolicitud(id, profile.id, fecha);
    if (!result.success) return { success: false, error: result.error };

    // R1: una venta sin traslado no avisa a Logística: queda lista para entregar.
    notificar(result.sinTraslado ? 'solicitud_lista_para_entregar' : 'solicitud_aprobada', id, profile.id);
    revalidarSolicitudes();
    return { success: true, message: mensajeSolicitudAprobada(Boolean(result.sinTraslado)) };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function rechazarSolicitudAction(id: string, motivo: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'jefe_local' && profile.rol !== 'administrador') {
      return { success: false, error: 'Solo el Jefe de Local o un Administrador pueden rechazar.' };
    }

    if (!motivo || motivo.trim().length < 5) {
      return { success: false, error: 'El motivo de rechazo es obligatorio (mínimo 5 caracteres).' };
    }

    const solicitud = await SolicitudesService.getSolicitudById(id);
    if (!solicitud) return { success: false, error: 'Solicitud no encontrada.' };

    if (profile.rol === 'jefe_local') {
      const errorSucursal = await validarSucursalJefeLocal(profile, solicitud.sucursal);
      if (errorSucursal) {
        return { success: false, error: errorSucursal.replace('gestionar', 'rechazar') };
      }
    }

    const result = await SolicitudesService.rechazarSolicitud(id, motivo, profile.id);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_rechazada', id, profile.id, { motivo: motivo.trim() });
    revalidarSolicitudes();
    return { success: true, message: 'Solicitud rechazada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function priorizarSolicitudAction(id: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'jefe_local') {
      return { success: false, error: 'Solo el Jefe de Local o un Administrador pueden priorizar.' };
    }

    const solicitud = await SolicitudesService.getSolicitudById(id);
    if (!solicitud) return { success: false, error: 'Solicitud no encontrada.' };

    if (profile.rol === 'jefe_local') {
      const errorSucursal = await validarSucursalJefeLocal(profile, solicitud.sucursal);
      if (errorSucursal) {
        return { success: false, error: errorSucursal.replace('gestionar', 'priorizar') };
      }
    }

    const result = await SolicitudesService.priorizarSolicitud(id, profile.id);
    if (!result.success) return { success: false, error: result.error };

    // Solo cuando entra a la cola; reordenarla no notifica.
    if (solicitud.estado !== 'priorizada') notificar('solicitud_priorizada', id, profile.id);

    revalidarSolicitudes();
    return { success: true, message: `Solicitud priorizada en la posición #${result.posicion} de la cola.` };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function priorizarEnPosicionAction(id: string, posicion: number) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'jefe_local') {
      return { success: false, error: 'Solo el Jefe de Local o un Administrador pueden priorizar.' };
    }

    const solicitud = await SolicitudesService.getSolicitudById(id);
    if (!solicitud) return { success: false, error: 'Solicitud no encontrada.' };

    if (profile.rol === 'jefe_local') {
      const errorSucursal = await validarSucursalJefeLocal(profile, solicitud.sucursal);
      if (errorSucursal) {
        return { success: false, error: errorSucursal.replace('gestionar', 'priorizar') };
      }
    }

    const result = await SolicitudesService.priorizarEnPosicion(id, posicion, profile.id);
    if (!result.success) return { success: false, error: result.error };

    if (solicitud.estado !== 'priorizada') notificar('solicitud_priorizada', id, profile.id);

    revalidarSolicitudes();
    return { success: true, message: `Solicitud priorizada en la posición #${result.posicion} de la cola.` };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function reordenarColaAction(sucursalId: number, orden: string[]) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'jefe_local') {
      return { success: false, error: 'Solo el Jefe de Local o un Administrador pueden reordenar la cola.' };
    }

    if (profile.rol === 'jefe_local') {
      const errorSucursal = await validarSucursalJefeLocal(profile, sucursalId);
      if (errorSucursal) {
        return { success: false, error: errorSucursal.replace('gestionar', 'reordenar la cola de') };
      }
    }

    const result = await SolicitudesService.reordenarCola(sucursalId, orden, profile.id);
    if (!result.success) return { success: false, error: result.error };

    revalidarSolicitudes();
    return { success: true, message: 'Cola de prioridades actualizada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function sacarDeColaAction(id: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'jefe_local') {
      return { success: false, error: 'Solo el Jefe de Local o un Administrador pueden sacar de la cola.' };
    }

    const solicitud = await SolicitudesService.getSolicitudById(id);
    if (!solicitud) return { success: false, error: 'Solicitud no encontrada.' };

    if (profile.rol === 'jefe_local') {
      const errorSucursal = await validarSucursalJefeLocal(profile, solicitud.sucursal);
      if (errorSucursal) {
        return { success: false, error: errorSucursal.replace('gestionar', 'sacar de la cola solicitudes de tus') };
      }
    }

    const result = await SolicitudesService.sacarDeCola(id, profile.id);
    if (!result.success) return { success: false, error: result.error };

    revalidarSolicitudes();
    return { success: true, message: 'Solicitud sacada de la cola de prioridades.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function cancelarSolicitudAction(id: string, motivo: string) {
  try {
    const profile = await requireProfile();

    if (!motivo || motivo.trim().length < 5) {
      return { success: false, error: 'El motivo de cancelación es obligatorio (mínimo 5 caracteres).' };
    }

    // Brecha 008: logística solo cancela dentro de sus zonas (antes, cualquiera).
    const solicitud = await requireSolicitudAccess(profile, id);

    const esEncargado =
      profile.rol === 'administrador' ||
      (profile.rol === 'jefe_local' &&
        (await OrganizacionService.usuarioTieneSucursal(profile.id, solicitud.sucursal))) ||
      (profile.rol === 'ejecutivo' && solicitud.ejecutivo_id === profile.id) ||
      profile.rol === 'logistica';

    if (!esEncargado) {
      return { success: false, error: 'No tienes permisos para cancelar esta solicitud.' };
    }

    const result = await SolicitudesService.cancelarSolicitud(id, motivo, profile.id);
    if (!result.success) return { success: false, error: result.error };

    // El estado antes de cancelar define a quién se avisa: solo a quien ya sabía de ella.
    notificar('solicitud_cancelada', id, profile.id, {
      motivo: motivo.trim(),
      estadoAnterior: solicitud.estado,
      canceladoPor: textoActor(profile),
    });

    revalidarSolicitudes();
    return { success: true, message: 'Solicitud cancelada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function eliminarSolicitudAction(id: string) {
  try {
    const profile = await requireProfile();

    const solicitud = await SolicitudesService.getSolicitudById(id);
    if (!solicitud) return { success: false, error: 'Solicitud no encontrada.' };

    const esEncargado =
      profile.rol === 'administrador' ||
      (profile.rol === 'jefe_local' &&
        (await validarSucursalJefeLocal(profile, solicitud.sucursal)) === null) ||
      (profile.rol === 'ejecutivo' && solicitud.ejecutivo_id === profile.id);

    if (!esEncargado) {
      return { success: false, error: 'No tienes permisos para eliminar esta solicitud.' };
    }

    const result = await SolicitudesService.eliminarSolicitud(id, profile.id);
    if (!result.success) return { success: false, error: result.error };

    revalidarSolicitudes();
    return { success: true, message: 'Solicitud eliminada definitivamente.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/** Reemplaza el vehículo de la solicitud (cada una lleva uno solo). */
export async function cambiarVehiculoAction(solicitudVehiculoId: string, nuevoVehiculoId: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'jefe_local' && profile.rol !== 'logistica') {
      return { success: false, error: 'No tienes permisos para gestionar vehículos.' };
    }
    if (!nuevoVehiculoId) return { success: false, error: 'Elige el vehículo nuevo.' };

    await requireSolicitudVehiculoAccess(profile, solicitudVehiculoId);

    const result = await SolicitudesService.cambiarVehiculo(solicitudVehiculoId, nuevoVehiculoId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    // Queda como observación y avisa en la campana al ejecutivo, al jefe y a la Logística asignada.
    if (result.solicitudId && result.detalle) {
      const obs = await SolicitudesService.agregarObservacion(result.solicitudId, profile.id, result.detalle);
      if (!obs.success) console.error('No se pudo guardar la observación del cambio de vehículo:', obs.error);
      notificar('nueva_observacion', result.solicitudId, profile.id, { mensaje: result.detalle });
    }

    revalidarSolicitudes();
    return { success: true, message: 'Vehículo de la solicitud cambiado.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function agregarObservacionAction(solicitudId: string, texto: string) {
  try {
    const profile = await requireProfile();

    if (!texto || texto.trim().length < 1) {
      return { success: false, error: 'La observación no puede estar vacía.' };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.agregarObservacion(solicitudId, profile.id, texto);
    if (!result.success) return { success: false, error: result.error };

    // Solo campana: una observación no genera correo.
    notificar('nueva_observacion', solicitudId, profile.id, { mensaje: texto.trim() });

    revalidarSolicitudes();
    return { success: true, message: 'Observación agregada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/** Brecha 004: antes no verificaba sesión ni alcance (endpoint público). */
export async function getObservacionesAction(solicitudId: string) {
  try {
    const profile = await requireProfile();
    await requireSolicitudAccess(profile, solicitudId);
    return await SolicitudesService.getObservaciones(solicitudId);
  } catch {
    return [];
  }
}

/** Brecha 004: antes no verificaba sesión ni alcance (endpoint público). */
export async function getAuditoriaAction(solicitudId: string) {
  try {
    const profile = await requireProfile();
    await requireSolicitudAccess(profile, solicitudId);
    return await SolicitudesService.getAuditoria(solicitudId);
  } catch {
    return [];
  }
}

/**
 * Detalle de una solicitud para abrirlo desde cualquier sección
 * (`AbrirSolicitudDetalle`). Devuelve también quién la consulta, que el modal
 * necesita para mostrar el rol de cada participante.
 */
export async function getSolicitudDetalleAction(solicitudId: string) {
  try {
    const profile = await requireProfile();
    await requireSolicitudAccess(profile, solicitudId);
    const solicitud = await SolicitudesService.getSolicitudCompleta(solicitudId);
    if (!solicitud) return { success: false as const, error: 'No se pudo cargar la solicitud.' };
    return { success: true as const, solicitud, usuario: { id: profile.id, rol: profile.rol } };
  } catch (err: unknown) {
    return { success: false as const, error: mensajeErrorUsuario(err, 'No se pudo cargar la solicitud.') };
  }
}

/**
 * Devuelve el detalle de contacto de un usuario (nombre, rol, sucursal,
 * teléfono y correo) para tarjetas y popups de datos de usuario.
 *
 * Brecha 006: email y teléfono solo se entregan si hay relación de trabajo
 * (ver `puedeVerContacto`). Si se indica `solicitudId` y el usuario consultado
 * participa en esa solicitud (a la que quien consulta tiene acceso), también.
 */
export async function getUsuarioDetalleAction(
  usuarioId: string,
  solicitudId?: string
): Promise<UsuarioDetalle | null> {
  try {
    const profile = await requireProfile();
    if (!usuarioId) return null;

    const detalle = await UsersService.getUsuarioDetalleById(usuarioId);
    if (!detalle) return null;

    let participante = false;
    if (solicitudId) {
      try {
        const sol = await requireSolicitudAccess(profile, solicitudId);
        participante = [sol.ejecutivo_id, sol.jefe_local_id, sol.logistica_id].includes(usuarioId);
      } catch {
        participante = false;
      }
    }

    return puedeVerContacto(profile, detalle, participante) ? detalle : ocultarContacto(detalle);
  } catch (err: unknown) {
    console.error('Error en getUsuarioDetalleAction:', err);
    return null;
  }
}

/**
 * Lista los candidatos a Ejecutivo para delegar una solicitud.
 *
 * Sin este guard cualquier usuario autenticado (incluido un ejecutivo) podía
 * enumerar todos los ejecutivos de la empresa. Solo el Jefe de Local (dentro de
 * su alcance) y el administrador pueden consultarla.
 */
export async function getEjecutivosPorSucursalAction(sucursalId: number | null): Promise<
  Array<{ id: string; nombre: string; apellido: string }>
> {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'jefe_local') {
      return [];
    }

    if (profile.rol === 'jefe_local' && sucursalId !== null && sucursalId !== undefined) {
      const errorSucursal = await validarSucursalJefeLocal(profile, sucursalId);
      if (errorSucursal) return [];
    }

    return await SolicitudesService.getEjecutivosPorSucursal(sucursalId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error inesperado';
    console.error('Error en getEjecutivosPorSucursalAction:', msg);
    return [];
  }
}

/**
 * Programa el traslado de una solicitud. El transportista es obligatorio
 * (pedido del cliente, 2026-10-19): lo usa el reporte para revisar su factura.
 */
export async function calendarizarSolicitudAction(
  solicitudId: string,
  fechaDespacho: string,
  transporte: AsignacionTransporte | null
) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'logistica' && profile.rol !== 'jefe_local') {
      return { success: false, error: 'No tienes permisos para calendarizar solicitudes.' };
    }

    if (!fechaDespacho || isNaN(Date.parse(fechaDespacho))) {
      return { success: false, error: 'La fecha de despacho no es válida.' };
    }
    if (esFechaAnteriorAHoy(fechaDespacho)) {
      return { success: false, error: 'La fecha de despacho no puede ser anterior al día de hoy.' };
    }
    if (!transporte?.patente?.trim()) {
      return { success: false, error: MENSAJE_TRANSPORTE_REQUERIDO };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.calendarizarSolicitud(
      solicitudId,
      fechaDespacho,
      profile.id,
      profile.rol,
      transporte
    );
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_calendarizada', solicitudId, profile.id);
    revalidarSolicitudes();
    return { success: true, message: 'Solicitud calendarizada exitosamente.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function descalendarizarSolicitudAction(solicitudId: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'logistica' && profile.rol !== 'jefe_local') {
      return { success: false, error: 'No tienes permisos para descalendarizar solicitudes.' };
    }

    const solicitud = await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.descalendarizarSolicitud(solicitudId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_descalendarizada', solicitudId, profile.id, {
      fechaAnterior: solicitud.fecha_tentativa_despacho ? formatFecha(solicitud.fecha_tentativa_despacho) : null,
    });

    revalidarSolicitudes();
    return { success: true, message: 'Solicitud devuelta a priorizada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/** R15: `guias` = id de solicitud_vehiculo -> número de guía (obligatorio por vehículo). */
export async function despacharSolicitudAction(solicitudId: string, guias: Record<string, string>) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'logistica') {
      return { success: false, error: 'No tienes permisos para despachar solicitudes.' };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.despacharSolicitud(solicitudId, profile.id, guias ?? {});
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_despachada', solicitudId, profile.id);
    revalidarSolicitudes();
    return { success: true, message: 'Solicitud despachada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function cancelarDespachoSolicitudAction(solicitudId: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'logistica') {
      return { success: false, error: 'No tienes permisos para cancelar el despacho de solicitudes.' };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.cancelarDespacharSolicitud(solicitudId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_despacho_revertido', solicitudId, profile.id);

    revalidarSolicitudes();
    return { success: true, message: 'Despacho cancelado: la solicitud volvió a Calendarizada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function recibirSolicitudAction(solicitudId: string, recepcion?: DatosRecepcion) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'jefe_local') {
      return { success: false, error: 'No tienes permisos para recibir solicitudes.' };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.recibirSolicitud(solicitudId, profile.id, recepcion);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_recepcionada', solicitudId, profile.id, {
      conNovedades: recepcion?.conNovedades ?? false,
      observacion: recepcion?.observacion?.trim() || null,
    });
    revalidarSolicitudes();
    return {
      success: true,
      message: recepcion?.conNovedades
        ? 'Solicitud recibida en destino con novedades registradas.'
        : 'Solicitud recibida en destino.',
    };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/**
 * R7/R16: Logística cambia la fecha de una solicitud ya calendarizada.
 * Solo Logística: es quien programa los traslados. El administrador queda
 * excluido a propósito (decisión de negocio, 2026-10-13); no agregarlo.
 */
export async function recalendarizarSolicitudAction(
  solicitudId: string,
  nuevaFecha: string,
  motivo?: string | null,
  transporte?: AsignacionTransporte | null
) {
  try {
    const profile = await requireProfile();
    requireRole(profile, ['logistica'], 'Solo Logística puede reprogramar traslados.');
    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.recalendarizarSolicitud(solicitudId, nuevaFecha, profile.id, motivo, transporte);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_recalendarizada', solicitudId, profile.id, {
      fechaAnterior: result.fechaAnterior ? formatFecha(result.fechaAnterior) : null,
      motivo: motivo?.trim() || null,
      soloTransporte: result.soloTransporte ?? false,
    });
    revalidarSolicitudes();
    return { success: true, message: result.soloTransporte ? 'Transporte actualizado.' : 'Traslado reprogramado.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/**
 * R8: Logística cancela una solicitud en tránsito con un motivo e indica dónde
 * queda el vehículo (`null` = sin ubicación asignada, por ejemplo en la ruta).
 * Solo Logística: el administrador queda excluido a propósito (decisión de
 * negocio, 2026-10-13); no agregarlo.
 */
export async function cancelarEnTransitoAction(
  solicitudId: string,
  motivo: string,
  ubicacionId: number | null
) {
  try {
    const profile = await requireProfile();
    requireRole(profile, ['logistica'], 'Solo Logística puede cancelar un traslado en tránsito.');
    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.cancelarEnTransito(solicitudId, motivo, ubicacionId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_cancelada_transito', solicitudId, profile.id, async () => ({
      motivo: motivo.trim(),
      ubicacionFinal: ubicacionId ? (await OrganizacionService.getBranch(ubicacionId))?.nombre ?? null : null,
    }));
    revalidarSolicitudes();
    return { success: true, message: 'Traslado cancelado. Se registró el motivo y la ubicación del vehículo.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

export async function finalizarSolicitudAction(solicitudId: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol === 'logistica') {
      return { success: false, error: 'No tienes permisos para finalizar solicitudes.' };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.finalizarSolicitud(solicitudId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_finalizada', solicitudId, profile.id);

    revalidarSolicitudes();
    return { success: true, message: 'Entrega al cliente registrada.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/**
 * Registra que el vehículo volvió de un evento y en qué sucursal quedó. El
 * jefe de local que pidió el evento, Logística de la zona o el administrador.
 */
export async function registrarRegresoEventoAction(solicitudId: string, ubicacionId: number) {
  try {
    const profile = await requireProfile();
    requireRole(
      profile,
      ['jefe_local', 'logistica', 'administrador'],
      'Solo el Jefe de Local, Logística o el Administrador registran el regreso de un evento.'
    );
    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.registrarRegresoEvento(solicitudId, Number(ubicacionId), profile.id);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_finalizada', solicitudId, profile.id);
    revalidarSolicitudes();
    return { success: true, message: 'Regreso registrado: el vehículo queda disponible.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

// ---------------------------------------------------------------------------
// DEV 2 — Asignación de encargado de Logística
// ---------------------------------------------------------------------------

/**
 * Logística (o admin) asigna un encargado a una solicitud Aprobada/Priorizada.
 * Si no se indica `logisticaId`, el usuario se auto-asigna.
 *
 * Reutiliza `solicitud.logistica_id` como "encargado de la solicitud".
 */
export async function asignarEncargadoAction(solicitudId: string, logisticaId?: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'administrador' && profile.rol !== 'logistica') {
      return { success: false, error: 'Solo Logística o el Administrador pueden asignar la solicitud.' };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const encargadoId = logisticaId && logisticaId.trim() !== '' ? logisticaId.trim() : profile.id;
    const result = await SolicitudesService.asignarEncargadoLogistica(solicitudId, encargadoId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    notificar('solicitud_asignada', solicitudId, profile.id);

    revalidarSolicitudes();
    return { success: true, message: 'Solicitud asignada a Logística.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/** Logística (o admin) suelta una solicitud asignada: vuelve al final de la cola. */
export async function desasignarEncargadoAction(solicitudId: string) {
  try {
    const profile = await requireProfile();
    requireRole(profile, ['logistica', 'administrador'], 'Solo Logística o el Administrador pueden soltar la solicitud.');
    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.desasignarEncargado(solicitudId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    revalidarSolicitudes();
    return { success: true, message: 'Solicitud devuelta a la cola.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/** Lista de usuarios de Logística activos, para el selector de encargado. */
export async function getEncargadosLogisticaAction(): Promise<
  Array<{ id: string; nombre: string; apellido: string; sucursal_nombre: string | null }>
> {
  try {
    const profile = await requireProfile();
    if (profile.rol !== 'administrador' && profile.rol !== 'logistica') return [];

    const usuarios = await UsersService.getUsers();
    return usuarios
      .filter((u) => u.rol === 'logistica' && u.activo)
      .map((u) => ({
        id: u.id,
        nombre: u.nombre,
        apellido: u.apellido,
        sucursal_nombre: u.sucursal_nombre ?? null,
      }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// DEV 2 — Insistencia del Ejecutivo (cooldown 24 h)
// ---------------------------------------------------------------------------

/** El Ejecutivo insiste para desbloquear el avance de su solicitud. */
export async function insistirSolicitudAction(solicitudId: string, mensaje?: string) {
  try {
    const profile = await requireProfile();

    if (profile.rol !== 'ejecutivo') {
      return { success: false, error: 'Solo el Ejecutivo puede insistir sobre una solicitud.' };
    }

    await requireSolicitudAccess(profile, solicitudId);

    const result = await SolicitudesService.insistirSolicitud(solicitudId, profile.id, mensaje);
    if (!result.success) {
      return {
        success: false,
        error: result.error,
        horas_restantes: result.proxima_insistencia_en_h ?? null,
      };
    }

    // Avisa a quien tiene la solicitud detenida según su estado (Jefe de Local o Logística).
    notificar('solicitud_insistencia', solicitudId, profile.id, { mensaje: mensaje?.trim() || null });

    revalidarSolicitudes();
    return {
      success: true,
      message: 'Insistencia registrada. Se notificó a los involucrados.',
      horas_restantes: result.proxima_insistencia_en_h ?? null,
    };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/** Horas restantes de cooldown del Ejecutivo para una solicitud (`null` = puede). */
export async function getCooldownInsistenciaAction(solicitudId: string) {
  try {
    const profile = await requireProfile();
    if (profile.rol !== 'ejecutivo') return { horas_restantes: null, ultima: null };
    return await SolicitudesService.getCooldownInsistencia(solicitudId, profile.id);
  } catch {
    return { horas_restantes: null, ultima: null };
  }
}

/**
 * QA #2: cooldowns de "Insistir" de varias solicitudes en una sola llamada.
 * Solo devuelve datos del propio usuario (filtra por su id), así que no expone
 * nada de solicitudes ajenas.
 */
export async function getCooldownsInsistenciaAction(solicitudIds: string[]): Promise<Record<string, number | null>> {
  try {
    const profile = await requireProfile();
    if (profile.rol !== 'ejecutivo' || !Array.isArray(solicitudIds)) return {};
    return await SolicitudesService.getCooldownsInsistencia(solicitudIds.slice(0, 1000), profile.id);
  } catch {
    return {};
  }
}

/** Historial de insistencias de una solicitud. */
export async function getInsistenciasAction(solicitudId: string) {
  try {
    const profile = await requireProfile();
    await requireSolicitudAccess(profile, solicitudId);
    return await SolicitudesService.getInsistencias(solicitudId);
  } catch {
    return [];
  }
}

export async function subirDocumentosSolicitudAction(solicitudId: string, formData: FormData) {
  try {
    if (!solicitudId) return { success: false, error: 'Solicitud inválida.' };
    const profile = await requireProfile();
    await requireSolicitudAccess(profile, solicitudId);

    const archivos = formData.getAll('archivos') as File[];
    if (!archivos.length) return { success: false, error: 'No se seleccionaron archivos.' };

    const preparados = await Promise.all(
      archivos.map(async (f) => ({
        nombre: f.name,
        tipo: f.type,
        tamano: f.size,
        buffer: await f.arrayBuffer(),
      }))
    );

    const result = await SolicitudesService.subirDocumentos(solicitudId, profile.id, preparados);
    if (!result.success) return { success: false, error: result.error };

    return { success: true, message: 'Documentos subidos correctamente.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al subir documentos') };
  }
}

export async function getDocumentosSolicitudAction(solicitudId: string) {
  try {
    const profile = await requireProfile();
    await requireSolicitudAccess(profile, solicitudId);
    return await SolicitudesService.getDocumentos(solicitudId);
  } catch {
    return [];
  }
}

/** QA #52: enlaces para ver imágenes y PDF de la solicitud sin descargarlos. */
export async function getVistasPreviasDocumentosAction(solicitudId: string): Promise<Record<string, string>> {
  try {
    const profile = await requireProfile();
    await requireSolicitudAccess(profile, solicitudId);
    return await SolicitudesService.getURLsVistaPrevia(solicitudId);
  } catch {
    return {};
  }
}

export async function eliminarDocumentoSolicitudAction(documentoId: string) {
  try {
    if (!documentoId) return { success: false, error: 'Documento inválido.' };
    const profile = await requireProfile();
    // Brecha 006: además del rol, alcance sobre la solicitud del documento.
    await requireDocumentoAccess(profile, documentoId);
    return await SolicitudesService.eliminarDocumento(documentoId, profile.id, profile.rol);
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al eliminar el documento') };
  }
}

export async function descargarDocumentoSolicitudAction(documentoId: string) {
  try {
    if (!documentoId) return { success: false, error: 'Documento inválido.' };
    const profile = await requireProfile();
    await requireDocumentoAccess(profile, documentoId);
    return await SolicitudesService.getURLDescarga(documentoId);
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al generar la descarga') };
  }
}
