'use server';

import { requireProfile } from '@/lib/auth/guards';
import { ErrorUsuario, mensajeErrorUsuario } from '@/lib/errores';
import { puedeAccederTraslado } from '@/lib/accesoTraslado';
import { revalidarSolicitudes } from '@/lib/rutas';
import { TrasladoService } from '@/services/traslado.service';
import { OrganizacionService } from '@/services/organizacion.service';
import { SucursalesService } from '@/services/sucursales.service';
import { UserProfile } from '@/types/auth.types';
import type { CreateTrasladoInput, DocumentoTraslado } from '@/types/traslado.types';
import type { DatosDespacho } from '@/types/transportista.types';
import type { DatosRecepcion } from '@/lib/recepcion';
import { NotificacionService } from '@/services/notificacion.service';
import { enSegundoPlano } from '@/lib/segundoPlano';

async function getProfileOrThrow(): Promise<UserProfile> {
  return requireProfile();
}

function esLogistica(profile: UserProfile): boolean {
  return profile.rol === 'administrador' || profile.rol === 'logistica';
}

/**
 * Crea un traslado interno entre sucursales moviendo vehículos YA VENDIDOS.
 * Solo Logística / Administrador. Los slots del destino se reservan en BD.
 */
export async function crearTrasladoAction(
  input: CreateTrasladoInput,
  vehiculoIds: string[]
) {
  try {
    const profile = await getProfileOrThrow();

    if (!esLogistica(profile)) {
      return { success: false, error: 'Solo Logística o el Administrador pueden crear traslados internos.' };
    }

    const result = await TrasladoService.crearTraslado(input, vehiculoIds, profile.id);
    if (!result.success) return { success: false, error: result.error };

    const trasladoId = result.traslado?.id;
    if (trasladoId) {
      enSegundoPlano(() => NotificacionService.notificarTrasladoInterno('traslado_interno_creado', trasladoId, profile.id));
    }
    revalidarSolicitudes();
    return { success: true, message: 'Traslado interno creado.', traslado: result.traslado };
  } catch (err: unknown) {
    const msg = mensajeErrorUsuario(err, 'Error inesperado');
    return { success: false, error: msg };
  }
}

/**
 * R12: crea un traslado por cada vehículo seleccionado (mismo origen y
 * destino). Devuelve los creados y los omitidos con su motivo.
 */
export async function crearTrasladosAction(input: CreateTrasladoInput, vehiculoIds: string[]) {
  try {
    const profile = await getProfileOrThrow();

    if (!esLogistica(profile)) {
      return {
        success: false,
        creados: [],
        omitidos: [],
        error: 'Solo Logística o el Administrador pueden crear traslados internos.',
      };
    }

    const result = await TrasladoService.crearTrasladosEnLote(input, vehiculoIds, profile.id);
    if (result.creados.length > 0) {
      // Un solo aviso por lote, con todos los vehículos (no uno por vehículo).
      const ids = result.creados.map((c) => c.trasladoId);
      enSegundoPlano(() => NotificacionService.notificarLoteTraslados(ids, profile.id));
      revalidarSolicitudes();
    }
    return result;
  } catch (err: unknown) {
    return { success: false, creados: [], omitidos: [], error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/** Despacha con su guía y empresa de transporte (obligatorias), patente y conductor (opcionales). */
export async function despacharTrasladoAction(trasladoId: string, datos: DatosDespacho) {
  try {
    const profile = await getProfileOrThrow();

    if (!esLogistica(profile)) {
      return { success: false, error: 'Solo Logística o el Administrador pueden despachar traslados.' };
    }

    const result = await TrasladoService.despacharTraslado(trasladoId, profile.id, datos);
    if (!result.success) return { success: false, error: result.error };

    enSegundoPlano(() => NotificacionService.notificarTrasladoInterno('traslado_interno_despachado', trasladoId, profile.id));
    revalidarSolicitudes();
    return { success: true, message: 'Traslado despachado.' };
  } catch (err: unknown) {
    const msg = mensajeErrorUsuario(err, 'Error inesperado');
    return { success: false, error: msg };
  }
}

/** Revierte el despacho: el traslado vuelve a pendiente y se anula la guía. */
export async function revertirDespachoTrasladoAction(trasladoId: string) {
  try {
    const profile = await getProfileOrThrow();

    if (!esLogistica(profile)) {
      return { success: false, error: 'Solo Logística o el Administrador pueden revertir el despacho de un traslado.' };
    }

    const result = await TrasladoService.revertirDespachoTraslado(trasladoId, profile.id);
    if (!result.success) return { success: false, error: result.error };

    enSegundoPlano(() =>
      NotificacionService.notificarTrasladoInterno('traslado_interno_despacho_revertido', trasladoId, profile.id)
    );
    revalidarSolicitudes();
    return { success: true, message: 'Despacho revertido: el traslado volvió a Pendiente.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado') };
  }
}

/**
 * El JL de la sucursal destino recepciona el traslado.
 * No existe acción de rechazo: el JL solo puede recepcionar.
 */
export async function recibirTrasladoAction(trasladoId: string, recepcion?: DatosRecepcion) {
  try {
    const profile = await getProfileOrThrow();

    if (!esLogistica(profile) && profile.rol !== 'jefe_local') {
      return { success: false, error: 'No tienes permisos para recepcionar traslados.' };
    }

    const result = await TrasladoService.recibirTraslado(trasladoId, profile.id, recepcion);
    if (!result.success) return { success: false, error: result.error };

    // Correo a Logística solo si hubo novedades; la campana siempre.
    enSegundoPlano(() =>
      NotificacionService.notificarTrasladoInterno('traslado_interno_recepcionado', trasladoId, profile.id, {
        conNovedades: recepcion?.conNovedades ?? false,
        observacion: recepcion?.observacion?.trim() || null,
      })
    );
    revalidarSolicitudes();
    return { success: true, message: 'Traslado recepcionado en destino.' };
  } catch (err: unknown) {
    const msg = mensajeErrorUsuario(err, 'Error inesperado');
    return { success: false, error: msg };
  }
}

/**
 * R8: cancela un traslado interno con un motivo. En tránsito se indica dónde
 * queda el vehículo (`null` = sin ubicación asignada) y solo puede Logística:
 * el administrador queda excluido a propósito (decisión de negocio,
 * 2026-10-13, confirmada en QA #47). Pendiente, también el administrador.
 */
export async function cancelarTrasladoAction(trasladoId: string, motivo: string, ubicacionId: number | null) {
  try {
    const profile = await getProfileOrThrow();
    if (!esLogistica(profile)) {
      return { success: false, error: 'Solo Logística o el Administrador pueden cancelar traslados.' };
    }

    const result = await TrasladoService.cancelarTraslado(
      trasladoId,
      profile.id,
      motivo,
      ubicacionId,
      profile.rol === 'administrador'
    );
    if (!result.success) return { success: false, error: result.error };

    const pendiente = result.estadoAnterior === 'pendiente';
    enSegundoPlano(async () => {
      const ubicacion = !pendiente && ubicacionId ? await OrganizacionService.getBranch(ubicacionId) : null;
      await NotificacionService.notificarTrasladoInterno('traslado_interno_cancelado', trasladoId, profile.id, {
        motivo: motivo.trim(),
        ubicacionFinal: ubicacion?.nombre ?? null,
        estadoAnterior: result.estadoAnterior ?? null,
      });
    });
    revalidarSolicitudes();
    return {
      success: true,
      message: pendiente
        ? 'Traslado cancelado. El vehículo sigue en su sucursal y queda disponible.'
        : 'Traslado cancelado. Se registró el motivo y la ubicación del vehículo.',
    };
  } catch (err: unknown) {
    const msg = mensajeErrorUsuario(err, 'Error inesperado');
    return { success: false, error: msg };
  }
}

/** Traslados visibles para el usuario según su rol. */
export async function getTrasladosAction() {
  try {
    const profile = await getProfileOrThrow();

    if (esLogistica(profile)) {
      return await TrasladoService.getTrasladosByLogistica(profile.id);
    }

    if (profile.rol === 'jefe_local') {
      const sucursales = await OrganizacionService.getUserAssignedBranches(profile.id);
      const unicos = [...new Set(sucursales.map((s) => s.id))];
      const listas = await Promise.all(
        // Origen o destino: el Jefe de Local también ve (y abre desde un aviso) los que salen de su sucursal.
        unicos.map((sid) => TrasladoService.getTrasladosDeSucursal(sid))
      );
      const todas = listas.flat();
      const porId = new Map(todas.map((t) => [t.id, t]));
      return [...porId.values()].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    }

    return [];
  } catch (err) {
    console.error('Error en getTrasladosAction:', err);
    return [];
  }
}

/** Vehículos para un traslado interno (listado completo, con búsqueda, filtros y paginación). */
export async function getVehiculosParaTrasladoAction(
  q?: string,
  page?: number,
  pageSize?: number,
  opciones?: { sucursalId?: number | null; marca?: string | null }
) {
  try {
    const profile = await getProfileOrThrow();
    if (!esLogistica(profile)) {
      return { vehiculos: [], total: 0, page: 1, pageSize: 12, totalPages: 0 };
    }
    return await TrasladoService.getVehiculosParaTraslado(q, page, pageSize, opciones);
  } catch {
    return { vehiculos: [], total: 0, page: 1, pageSize: 12, totalPages: 0 };
  }
}

/** Sucursales con su capacidad de slots, para el formulario de traslado. */
export async function getSucursalesTrasladoAction() {
  try {
    const profile = await getProfileOrThrow();
    if (!esLogistica(profile) && profile.rol !== 'jefe_local') return [];
    return await SucursalesService.getSucursales();
  } catch {
    return [];
  }
}

// -----------------------------------------------------------------------------
// QA #49: fotos y documentos de un traslado interno
// -----------------------------------------------------------------------------

const MENSAJE_SIN_ACCESO_TRASLADO = 'No tienes acceso a este traslado.';

/** Valida que el usuario tenga alcance sobre el traslado (lanza ErrorUsuario si no). */
async function requireTrasladoAccess(profile: UserProfile, trasladoId: string) {
  const traslado = await TrasladoService.getTrasladoById(trasladoId);
  if (!traslado) throw new ErrorUsuario('Traslado no encontrado.');
  let alcance: number[] = [];
  if (profile.rol === 'logistica') {
    alcance = await OrganizacionService.getSucursalIdsDeZonasUsuario(profile.id);
  } else if (profile.rol === 'jefe_local') {
    alcance = (await OrganizacionService.getUserAssignedBranches(profile.id)).map((s) => s.id);
  }
  if (!puedeAccederTraslado(profile.rol, profile.id, traslado, alcance)) {
    throw new ErrorUsuario(MENSAJE_SIN_ACCESO_TRASLADO);
  }
  return traslado;
}

export async function subirDocumentosTrasladoAction(trasladoId: string, formData: FormData) {
  try {
    if (!trasladoId) return { success: false, error: 'Traslado inválido.' };
    const profile = await getProfileOrThrow();
    await requireTrasladoAccess(profile, trasladoId);
    const archivos = formData.getAll('archivos') as File[];
    if (!archivos.length) return { success: false, error: 'No se seleccionaron archivos.' };
    const preparados = await Promise.all(
      archivos.map(async (f) => ({ nombre: f.name, tipo: f.type, tamano: f.size, buffer: await f.arrayBuffer() }))
    );
    const result = await TrasladoService.subirDocumentos(trasladoId, profile.id, preparados);
    if (!result.success) return { success: false, error: result.error };
    return { success: true, message: 'Documentos subidos correctamente.' };
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al subir documentos') };
  }
}

export async function getDocumentosTrasladoAction(trasladoId: string): Promise<DocumentoTraslado[]> {
  try {
    const profile = await getProfileOrThrow();
    await requireTrasladoAccess(profile, trasladoId);
    return await TrasladoService.getDocumentos(trasladoId);
  } catch {
    return [];
  }
}

export async function getVistasPreviasTrasladoAction(trasladoId: string): Promise<Record<string, string>> {
  try {
    const profile = await getProfileOrThrow();
    await requireTrasladoAccess(profile, trasladoId);
    return await TrasladoService.getURLsVistaPrevia(trasladoId);
  } catch {
    return {};
  }
}

export async function descargarDocumentoTrasladoAction(documentoId: string) {
  try {
    if (!documentoId) return { success: false, error: 'Documento inválido.' };
    const profile = await getProfileOrThrow();
    const trasladoId = await TrasladoService.getTrasladoIdDeDocumento(documentoId);
    if (!trasladoId) return { success: false, error: 'El documento no existe.' };
    await requireTrasladoAccess(profile, trasladoId);
    return await TrasladoService.getURLDescarga(documentoId);
  } catch (err: unknown) {
    return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al generar la descarga') };
  }
}
