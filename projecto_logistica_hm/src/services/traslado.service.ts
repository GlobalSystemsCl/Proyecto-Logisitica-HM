import { createAdminClient } from '@/lib/supabase/admin';
import { OrganizacionService } from '@/services/organizacion.service';
import { BUCKET_DOCUMENTOS, ESTADOS_ACTIVOS_TRASLADO, ESTADOS_BLOQUEAN_VEHICULO, SolicitudesService } from '@/services/solicitudes.service';
import { admiteVistaPrevia, TAMANO_MAXIMO_DOCUMENTO, validarContenidoArchivo } from '@/lib/archivos';
import type {
  CreateTrasladoInput,
  DocumentoTraslado,
  EstadoTraslado,
  TrasladoInterno,
  VehiculosParaTrasladoResult,
} from '@/types/traslado.types';
import { esFuncionInexistente, mensajeErrorUsuario } from '@/lib/errores';
import { obtenerTodasLasFilas } from '@/lib/paginacion';
import { mensajeVehiculosSinUbicacion } from '@/lib/vehiculo';
import { errorNumeroGuia, normalizarGuia } from '@/lib/guiaDespacho';
import type { DatosDespacho } from '@/types/transportista.types';
import { validarLoteTraslados, type OmitidoLote } from '@/lib/trasladosLote';
import { sumarDias } from '@/lib/calendario';
import { TransportistaService } from '@/services/transportista.service';
import { sanitizarTerminoBusqueda } from '@/lib/busqueda';
import { validarMotivoCancelacion, validarRecepcion, type DatosRecepcion } from '@/lib/recepcion';

/**
 * Traslados internos: mueven vehículos ENTRE SUCURSALES (solo movimiento de
 * inventario). Solo se trasladan vehículos en estado `liberado`; al crearse el
 * traslado, la fila de `traslado_interno_vehiculo` queda `reservado` y, al
 * recepcionar, vuelve a `liberado` (el vehículo puede tomar una nueva solicitud).
 *
 * El estado `vendido` es EXCLUSIVO del flujo de solicitudes de ejecutivos (se
 * marca al entregar el vehículo al cliente); los traslados jamás marcan venta.
 *
 * Diferencias clave respecto de una solicitud normal:
 *  - solo aceptan vehículos `liberado` (ni `reservado` ni `vendido`)
 *  - al recepcionar, `vehiculo.ubicacion` pasa a la sucursal destino y la fila
 *    del traslado pasa de `reservado` a `liberado`
 *  - NO validan capacidad de slots del destino (solo informativos)
 *  - el JL destino solo puede recepcionar: no existe acción de rechazo
 *
 * Los contadores de slots y el movimiento de vehículos viven en triggers de BD
 * (migraciones `20260928_traslado_interno.sql`,
 * `20261002_restaurar_contadores_slots.sql`): al crear el traslado el destino
 * suman `slots_reservados`/`slots_ocupados`; al recepcionar se decrementa
 * `slots_reservados` y la fila vuelve a `liberado`. La validación por capacidad
 * fue eliminada — los slots son solo informativos y pueden sobrepasarse.
 * Este servicio solo valida permisos/estado y escribe las filas.
 */
const TRASLADO_SELECT = `id, numero, origen_id, destino_id, logistica_id, estado,
  fecha_despacho, fecha_recepcion, observacion, created_at, updated_at,
  motivo_cancelacion, fecha_cancelacion, recepcion_con_novedades, observacion_recepcion, transportista_id,
  patente_camion, conductor_nombre,
  transportista:transportista_id(id, nombre, rut),
  origen:sucursal!traslado_interno_origen_id_fkey(nombre),
  destino:sucursal!traslado_interno_destino_id_fkey(nombre),
  logistica:usuario!traslado_interno_logistica_id_fkey(nombre, apellido),
  traslado_interno_vehiculo(
    id, disponibilidad, vehiculo_id, numero_guia,
    vehiculo:vehiculo_id(id, chasis, patente, marca, modelo, anio, color, ubicacion)
  )`;

/** Respuesta cuando otro usuario cambió el traslado entre la lectura y la escritura. */
export const MENSAJE_CONFLICTO_TRASLADO =
  'El traslado cambió de estado mientras realizabas la acción. Recarga la página e inténtalo de nuevo.';

/** Vehículo de la búsqueda para traslados, antes de marcar `en_traslado_activo`. */
interface FilaVehiculoTraslado {
  id: string;
  chasis: string;
  patente: string | null;
  marca: string;
  modelo: string;
  anio: number;
  color: string | null;
  ubicacion: number | null;
  ubicacion_nombre: string | null;
}

interface TrasladoRawRow {
  id: string;
  numero?: number | null;
  origen_id: number;
  destino_id: number;
  logistica_id: string;
  estado: EstadoTraslado;
  fecha_despacho: string | null;
  fecha_recepcion: string | null;
  observacion: string | null;
  created_at: string;
  updated_at: string;
  motivo_cancelacion?: string | null;
  fecha_cancelacion?: string | null;
  recepcion_con_novedades?: boolean | null;
  observacion_recepcion?: string | null;
  transportista?: { id: string; nombre: string; rut: string } | null;
  patente_camion?: string | null;
  conductor_nombre?: string | null;
  origen: { nombre: string | null } | null;
  destino: { nombre: string | null } | null;
  logistica: { nombre: string; apellido: string } | null;
  traslado_interno_vehiculo: Array<{
    id: string;
    disponibilidad: 'reservado' | 'liberado' | 'vendido';
    vehiculo_id: string;
    numero_guia?: string | null;
    vehiculo: {
      id: string;
      chasis: string;
      patente: string | null;
      marca: string;
      modelo: string;
      anio: number;
      color: string | null;
      ubicacion: number | null;
    } | null;
  }> | null;
}

function mapTraslado(row: TrasladoRawRow): TrasladoInterno {
  const logistica = row.logistica
    ? `${row.logistica.nombre} ${row.logistica.apellido}`.trim()
    : null;

  return {
    id: row.id,
    numero: row.numero ?? null,
    origen_id: row.origen_id,
    origen_nombre: row.origen?.nombre ?? null,
    destino_id: row.destino_id,
    destino_nombre: row.destino?.nombre ?? null,
    logistica_id: row.logistica_id,
    logistica_nombre: logistica,
    estado: row.estado,
    fecha_despacho: row.fecha_despacho,
    fecha_recepcion: row.fecha_recepcion,
    observacion: row.observacion,
    created_at: row.created_at,
    updated_at: row.updated_at,
    motivo_cancelacion: row.motivo_cancelacion ?? null,
    fecha_cancelacion: row.fecha_cancelacion ?? null,
    recepcion_con_novedades: row.recepcion_con_novedades ?? null,
    observacion_recepcion: row.observacion_recepcion ?? null,
    transportista: row.transportista ?? null,
    patente_camion: row.patente_camion ?? null,
    conductor_nombre: row.conductor_nombre ?? null,
    vehiculos: (row.traslado_interno_vehiculo || [])
      .filter((tv) => tv.vehiculo)
      .map((tv) => ({
        traslado_vehiculo_id: tv.id,
        disponibilidad: tv.disponibilidad,
        numero_guia: tv.numero_guia ?? null,
        id: tv.vehiculo!.id,
        chasis: tv.vehiculo!.chasis,
        patente: tv.vehiculo!.patente,
        marca: tv.vehiculo!.marca,
        modelo: tv.vehiculo!.modelo,
        anio: tv.vehiculo!.anio,
        color: tv.vehiculo!.color,
        ubicacion: tv.vehiculo!.ubicacion,
      })),
  };
}

export class TrasladoService {
  /**
   * Crea un traslado interno con los vehículos indicados.
   * Solo acepta vehículos en estado `liberado` (movimiento de inventario);
   * rechaza los `reservado` (en solicitud activa) y los `vendido`.
   * No valida capacidad de slots del destino (solo informativos).
   */
  static async crearTraslado(
    input: CreateTrasladoInput,
    vehiculosIds: string[],
    logisticaId: string
  ): Promise<{ success: boolean; traslado?: TrasladoInterno; error?: string }> {
    try {
      const admin = createAdminClient();

      // R14: cada traslado interno mueve un solo vehículo.
      if (vehiculosIds.length !== 1) {
        return {
          success: false,
          error:
            vehiculosIds.length === 0
              ? 'Debes seleccionar el vehículo del traslado.'
              : 'Cada traslado interno lleva un solo vehículo.',
        };
      }
      if (input.origen_id === input.destino_id) {
        return { success: false, error: 'El origen y el destino del traslado deben ser distintos.' };
      }

      const { data: sucursales, error: sucError } = await admin
        .from('sucursal')
        .select('id')
        .in('id', [input.origen_id, input.destino_id]);

      if (sucError) return { success: false, error: mensajeErrorUsuario(sucError, 'No se pudo completar la operación.') };
      if (!sucursales || sucursales.length !== 2) {
        return { success: false, error: 'La sucursal de origen o destino no existe.' };
      }

      const { data: vendedor, error: userError } = await admin
        .from('usuario')
        .select('id, rol, activo')
        .eq('id', logisticaId)
        .maybeSingle();

      if (userError || !vendedor) return { success: false, error: 'Usuario no encontrado.' };
      if (vendedor.rol !== 'logistica' && vendedor.rol !== 'administrador') {
        return { success: false, error: 'Solo Logística o el Administrador pueden crear traslados.' };
      }
      if (vendedor.activo === false) return { success: false, error: 'El usuario está inactivo.' };

      const { data: enTraslado, error: trasError } = await admin
        .from('traslado_interno_vehiculo')
        .select('vehiculo_id, traslado:traslado_interno!inner(estado)')
        .in('vehiculo_id', vehiculosIds)
        .in('traslado.estado', [...ESTADOS_ACTIVOS_TRASLADO]);

      if (trasError) return { success: false, error: mensajeErrorUsuario(trasError, 'No se pudo verificar si el vehículo ya tiene un traslado.') };
      const yaEnTraslado = new Set(
        ((enTraslado || []) as unknown as Array<{ vehiculo_id: string }>).map((t) => t.vehiculo_id)
      );
      if (yaEnTraslado.size > 0) {
        return { success: false, error: 'Alguno de los vehículos ya tiene un traslado pendiente o en curso.' };
      }

      // Solo se trasladan vehículos en estado 'liberado' (inventario disponible):
      // se excluyen los reservados en una solicitud activa y los vendidos.
      const [reservados, vendidos] = await Promise.all([
        admin
          .from('solicitud_vehiculo')
          .select('vehiculo_id, solicitud!inner(estado)')
          .eq('disponibilidad', 'reservado')
          .in('vehiculo_id', vehiculosIds)
          .in('solicitud.estado', [...ESTADOS_BLOQUEAN_VEHICULO]),
        admin
          .from('solicitud_vehiculo')
          .select('vehiculo_id')
          .eq('disponibilidad', 'vendido')
          .in('vehiculo_id', vehiculosIds),
      ]);

      const noLiberados = new Set<string>([
        ...((reservados?.data || []) as unknown as Array<{ vehiculo_id: string }>).map((r) => r.vehiculo_id),
        ...((vendidos?.data || []) as unknown as Array<{ vehiculo_id: string }>).map((v) => v.vehiculo_id),
      ]);

      if (noLiberados.size > 0) {
        return {
          success: false,
          error: 'Solo los vehículos disponibles pueden trasladarse.',
        };
      }

      // R6: el vehículo debe estar en la sucursal de origen (uno sin ubicación,
      // en tránsito o container, nunca se traslada).
      const { data: ubicaciones, error: ubicError } = await admin
        .from('vehiculo')
        .select('id, chasis, ubicacion')
        .in('id', vehiculosIds);
      if (ubicError) return { success: false, error: mensajeErrorUsuario(ubicError, 'No se pudo verificar la ubicación de los vehículos.') };
      const filasUbic = (ubicaciones ?? []) as Array<{ id: string; chasis: string; ubicacion: number | null }>;
      if (filasUbic.length < vehiculosIds.length) {
        return { success: false, error: 'Uno o más vehículos seleccionados ya no existen en el inventario.' };
      }
      const sinUbicacion = filasUbic.filter((v) => v.ubicacion === null).map((v) => v.chasis);
      if (sinUbicacion.length > 0) return { success: false, error: mensajeVehiculosSinUbicacion(sinUbicacion) };
      const enOtraSucursal = filasUbic.filter((v) => v.ubicacion !== input.origen_id).map((v) => v.chasis);
      if (enOtraSucursal.length > 0) {
        return {
          success: false,
          error: `El vehículo ${enOtraSucursal.join(', ')} no está en la sucursal de origen del traslado.`,
        };
      }

      const { data: traslado, error: insertError } = await admin
        .from('traslado_interno')
        .insert({
          origen_id: input.origen_id,
          destino_id: input.destino_id,
          logistica_id: logisticaId,
          estado: 'pendiente',
          observacion: input.observacion?.trim() || null,
        })
        .select('id')
        .single();

      if (insertError || !traslado) {
        return { success: false, error: insertError ? mensajeErrorUsuario(insertError, 'No se pudo crear el traslado.') : 'No se pudo crear el traslado.' };
      }

      const trasladoId = (traslado as { id: string }).id;

      const { error: vehError } = await admin
        .from('traslado_interno_vehiculo')
        .insert(vehiculosIds.map((vehiculoId) => ({ traslado_id: trasladoId, vehiculo_id: vehiculoId })));

      if (vehError) {
        // rollback: el traslado se crea sin vehículos, se elimina
        await admin.from('traslado_interno').delete().eq('id', trasladoId);
        return { success: false, error: mensajeErrorUsuario(vehError, 'No se pudo completar la operación.') };
      }

      await SolicitudesService.registrarAuditoria(
        logisticaId,
        'traslado_interno',
        trasladoId,
        'creacion',
        null,
        {
          origen_id: input.origen_id,
          destino_id: input.destino_id,
          vehiculos: vehiculosIds.length,
          estado: 'pendiente',
        }
      );

      const creado = await TrasladoService.getTrasladoById(trasladoId);
      return { success: true, traslado: creado ?? undefined };
    } catch (err: unknown) {
      const msg = mensajeErrorUsuario(err, 'Error inesperado al crear el traslado');
      return { success: false, error: msg };
    }
  }

  /**
   * R12: crea un traslado por vehículo con el mismo origen y destino. Cada traslado se valida por separado (disponible, en la
   * sucursal de origen, sin otro traslado): los que fallan se informan con su
   * motivo y no impiden crear los demás.
   */
  static async crearTrasladosEnLote(
    input: CreateTrasladoInput,
    vehiculosIds: string[],
    userId: string
  ): Promise<{
    success: boolean;
    creados: Array<{ vehiculoId: string; trasladoId: string }>;
    omitidos: OmitidoLote[];
    error?: string;
  }> {
    const errorLote = validarLoteTraslados(vehiculosIds);
    if (errorLote) return { success: false, creados: [], omitidos: [], error: errorLote };
    if (input.origen_id === input.destino_id) {
      return { success: false, creados: [], omitidos: [], error: 'El origen y el destino del traslado deben ser distintos.' };
    }

    const creados: Array<{ vehiculoId: string; trasladoId: string }> = [];
    const omitidos: OmitidoLote[] = [];
    // En serie: el trigger de slots y las validaciones de cada traslado leen
    // el estado que dejó el anterior.
    for (const vehiculoId of [...new Set(vehiculosIds)]) {
      const res = await TrasladoService.crearTraslado(input, [vehiculoId], userId);
      if (res.success && res.traslado) creados.push({ vehiculoId, trasladoId: res.traslado.id });
      else omitidos.push({ vehiculoId, error: res.error ?? 'No se pudo crear el traslado.' });
    }
    return { success: creados.length > 0, creados, omitidos };
  }

  /**
   * Despacha: `pendiente` -> `en_transito`. Igual que en las solicitudes, aquí
   * se indica la guía y la empresa de transporte (obligatorias), y la patente y
   * el conductor (opcionales, 2026-12-15). La función SQL `fn_despachar_traslado_interno` guarda todo en una transacción.
   */
  static async despacharTraslado(
    trasladoId: string,
    logisticaId: string,
    datos: DatosDespacho
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const errorGuia = errorNumeroGuia(datos?.numeroGuia);
      if (errorGuia) return { success: false, error: errorGuia };
      const admin = createAdminClient();

      const actual = await TrasladoService.getTrasladoById(trasladoId);
      if (!actual) return { success: false, error: 'Traslado no encontrado.' };
      if (actual.estado === 'en_transito') return { success: true };
      if (actual.estado !== 'pendiente') {
        return { success: false, error: 'Solo los traslados Pendientes pueden despacharse.' };
      }
      if (!(await TrasladoService.puedeDespachar(logisticaId, actual))) {
        return {
          success: false,
          error: 'Solo la Logística asignada al traslado, la de la zona o el Administrador pueden despacharlo.',
        };
      }

      const transporte = await TransportistaService.resolverTransporte(datos.transporte);
      if (!transporte.ok) return { success: false, error: transporte.error };

      const guia = normalizarGuia(datos.numeroGuia);
      const { data: fechaDespacho, error } = await admin.rpc('fn_despachar_traslado_interno', {
        p_traslado_id: trasladoId,
        p_usuario_id: logisticaId,
        p_numero_guia: guia,
        p_transportista_id: transporte.datos.transportista_id,
        p_patente: transporte.datos.patente_camion,
        p_conductor: transporte.datos.conductor_nombre,
      });
      if (error) return { success: false, error: mensajeErrorUsuario(error, 'No se pudo despachar el traslado.') };

      await SolicitudesService.registrarAuditoria(
        logisticaId,
        'traslado_interno',
        trasladoId,
        'despacho',
        { estado: 'pendiente' },
        { estado: 'en_transito', fecha_despacho: fechaDespacho, numero_guia: guia, ...transporte.datos }
      );

      return { success: true };
    } catch (err: unknown) {
      const msg = mensajeErrorUsuario(err, 'Error inesperado al despachar el traslado');
      return { success: false, error: msg };
    }
  }

  /** Despachar o revertir el despacho: Logística asignada, la de la zona o el administrador. */
  private static async puedeDespachar(
    usuarioId: string,
    traslado: { logistica_id: string; origen_id: number; destino_id: number }
  ): Promise<boolean> {
    if (traslado.logistica_id === usuarioId) return true;
    const { data: user } = await createAdminClient().from('usuario').select('rol').eq('id', usuarioId).maybeSingle();
    if (user?.rol === 'administrador') return true;
    return user?.rol === 'logistica' && (await TrasladoService.tieneZonaDelTraslado(usuarioId, traslado));
  }

  /**
   * Revierte el despacho: `en_transito` -> `pendiente` (el vehículo no salió o
   * un dato quedó mal). La función SQL anula la guía y limpia el transporte,
   * que se vuelven a indicar al despachar; el vehículo sigue reservado.
   */
  static async revertirDespachoTraslado(
    trasladoId: string,
    usuarioId: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const actual = await TrasladoService.getTrasladoById(trasladoId);
      if (!actual) return { success: false, error: 'Traslado no encontrado.' };
      if (actual.estado !== 'en_transito') {
        return { success: false, error: 'Solo se revierte el despacho de un traslado En tránsito.' };
      }
      if (!(await TrasladoService.puedeDespachar(usuarioId, actual))) {
        return {
          success: false,
          error: 'Solo la Logística asignada al traslado, la de la zona o el Administrador pueden revertir el despacho.',
        };
      }

      const { error } = await createAdminClient().rpc('fn_revertir_despacho_traslado_interno', { p_traslado_id: trasladoId });
      if (error) return { success: false, error: mensajeErrorUsuario(error, 'No se pudo revertir el despacho.') };

      await SolicitudesService.registrarAuditoria(
        usuarioId,
        'traslado_interno',
        trasladoId,
        'despacho_revertido',
        {
          estado: 'en_transito',
          fecha_despacho: actual.fecha_despacho,
          numero_guia: actual.vehiculos[0]?.numero_guia ?? null,
          transportista_id: actual.transportista?.id ?? null,
          patente_camion: actual.patente_camion,
          conductor_nombre: actual.conductor_nombre,
        },
        { estado: 'pendiente', fecha_despacho: null }
      );

      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al revertir el despacho') };
    }
  }

  /**
   * JL de la sucursal destino recepciona: `en_transito` -> `recepcionado`.
   * NO existe acción de rechazo para el JL (solo aviso).
   */
  static async recibirTraslado(
    trasladoId: string,
    jefeLocalId: string,
    recepcion?: DatosRecepcion
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const admin = createAdminClient();

      const errorRecepcion = validarRecepcion(recepcion);
      if (errorRecepcion) return { success: false, error: errorRecepcion };

      const actual = await TrasladoService.getTrasladoById(trasladoId);
      if (!actual) return { success: false, error: 'Traslado no encontrado.' };
      if (actual.estado === 'recepcionado') return { success: true };
      if (actual.estado !== 'en_transito') {
        return { success: false, error: 'Solo los traslados En tránsito pueden receptarse.' };
      }

      const { data: user, error: userError } = await admin
        .from('usuario')
        .select('rol')
        .eq('id', jefeLocalId)
        .maybeSingle();

      if (userError || !user) return { success: false, error: 'Usuario no encontrado.' };

      if (user.rol !== 'administrador') {
        const tieneSucursal = await OrganizacionService.usuarioTieneSucursal(
          jefeLocalId,
          actual.destino_id
        );
        if (user.rol !== 'jefe_local' || !tieneSucursal) {
          return {
            success: false,
            error: 'Solo el jefe de local de la sucursal destino puede recepcionar el traslado.',
          };
        }
      }

      const ahora = new Date().toISOString();
      const { data, error } = await admin
        .from('traslado_interno')
        .update({
          estado: 'recepcionado',
          fecha_recepcion: ahora,
          recepcion_con_novedades: recepcion?.conNovedades ?? false,
          observacion_recepcion: recepcion?.observacion?.trim() || null,
        })
        .eq('id', trasladoId)
        .eq('estado', 'en_transito')
        .select('id');

      if (error) return { success: false, error: mensajeErrorUsuario(error, 'No se pudo completar la operación.') };
      if (Array.isArray(data) && data.length === 0) return { success: false, error: MENSAJE_CONFLICTO_TRASLADO };

      await SolicitudesService.registrarAuditoria(
        jefeLocalId,
        'traslado_interno',
        trasladoId,
        'recepcion',
        { estado: 'en_transito' },
        {
          estado: 'recepcionado',
          fecha_recepcion: ahora,
          con_novedades: recepcion?.conNovedades ?? false,
          observacion: recepcion?.observacion?.trim() || null,
        }
      );

      return { success: true };
    } catch (err: unknown) {
      const msg = mensajeErrorUsuario(err, 'Error inesperado al recepcionar el traslado');
      return { success: false, error: msg };
    }
  }

  /**
   * R8: cancela un traslado interno. En tránsito, solo Logística: el encargado
   * del traslado o un usuario con la zona del origen o del destino. Pendiente
   * (aún no sale), también el administrador, que puede haberlo creado; el
   * vehículo conserva su ubicación. La función SQL `fn_cancelar_traslado_interno` lo hace en una
   * transacción: estado `cancelado`, reserva liberada, vehículo en la
   * ubicación indicada (`null` = sin ubicación) y slots del destino descontados.
   */
  static async cancelarTraslado(
    trasladoId: string,
    logisticaId: string,
    motivo: string,
    ubicacionId: number | null,
    esAdministrador = false
  ): Promise<{ success: boolean; estadoAnterior?: 'pendiente' | 'en_transito'; error?: string }> {
    try {
      const errorMotivo = validarMotivoCancelacion(motivo);
      if (errorMotivo) return { success: false, error: errorMotivo };

      const actual = await TrasladoService.getTrasladoById(trasladoId);
      if (!actual) return { success: false, error: 'Traslado no encontrado.' };
      const estadoAnterior = actual.estado;
      if (estadoAnterior !== 'pendiente' && estadoAnterior !== 'en_transito') {
        return { success: false, error: 'Solo los traslados pendientes o en tránsito pueden cancelarse.' };
      }
      if (esAdministrador && estadoAnterior === 'en_transito') {
        return { success: false, error: 'Solo Logística puede cancelar un traslado en tránsito.' };
      }

      if (!esAdministrador && actual.logistica_id !== logisticaId) {
        if (!(await TrasladoService.tieneZonaDelTraslado(logisticaId, actual))) {
          return { success: false, error: 'Solo la Logística asignada al traslado o Logística de la zona pueden cancelar este traslado.' };
        }
      }

      // Pendiente: el vehículo no se ha movido, sigue en el origen.
      const ubicacion = estadoAnterior === 'pendiente' ? actual.origen_id : ubicacionId;
      const admin = createAdminClient();
      const { error } = await admin.rpc('fn_cancelar_traslado_interno', {
        p_traslado_id: trasladoId,
        p_usuario_id: logisticaId,
        p_motivo: motivo.trim(),
        p_ubicacion: ubicacion,
      });
      if (error) return { success: false, error: mensajeErrorUsuario(error, 'No se pudo cancelar el traslado.') };

      await SolicitudesService.registrarAuditoria(
        logisticaId,
        'traslado_interno',
        trasladoId,
        estadoAnterior === 'pendiente' ? 'cancelacion' : 'cancelacion_transito',
        { estado: estadoAnterior },
        { estado: 'cancelado', motivo: motivo.trim(), ubicacion }
      );

      return { success: true, estadoAnterior };
    } catch (err: unknown) {
      return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al cancelar el traslado') };
    }
  }

  /** El usuario tiene la zona del origen o del destino del traslado. */
  static async tieneZonaDelTraslado(
    usuarioId: string,
    traslado: { origen_id: number; destino_id: number }
  ): Promise<boolean> {
    const alcance = await OrganizacionService.getSucursalIdsDeZonasUsuario(usuarioId);
    return alcance.includes(traslado.origen_id) || alcance.includes(traslado.destino_id);
  }

  /** Traslados de Logística: los asignados y los que salen o llegan a sus zonas (admin: todos). */
  static async getTrasladosByLogistica(logisticaId: string): Promise<TrasladoInterno[]> {
    try {
      const admin = createAdminClient();
      const { data: user } = await admin.from('usuario').select('rol').eq('id', logisticaId).maybeSingle();
      const verTodos = user?.rol === 'administrador';

      let query = admin.from('traslado_interno').select(TRASLADO_SELECT);
      if (!verTodos) {
        const ids = await OrganizacionService.getSucursalIdsDeZonasUsuario(logisticaId);
        query =
          ids.length > 0
            ? query.or(`logistica_id.eq.${logisticaId},origen_id.in.(${ids.join(',')}),destino_id.in.(${ids.join(',')})`)
            : query.eq('logistica_id', logisticaId);
      }

      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) {
        console.error('Error al listar traslados de logística:', error);
        return [];
      }
      return ((data || []) as unknown as TrasladoRawRow[]).map(mapTraslado);
    } catch (err) {
      console.error('Error en getTrasladosByLogistica:', err);
      return [];
    }
  }

  /**
   * Traslados internos despachados entre dos fechas (`YYYY-MM-DD`), para el
   * reporte de movimientos. `origenIds`: sucursales de origen del alcance
   * (`null` = todas, administrador; vacía = ninguna). Consulta con un día de
   * margen: el día exacto, en hora de Chile, lo filtra `unirMovimientos`.
   */
  static async getTrasladosDespachados(
    desde: string,
    hasta: string,
    origenIds: number[] | null
  ): Promise<TrasladoInterno[]> {
    if (origenIds !== null && origenIds.length === 0) return [];
    try {
      const admin = createAdminClient();
      let query = admin
        .from('traslado_interno')
        .select(TRASLADO_SELECT)
        .gte('fecha_despacho', sumarDias(desde, -1))
        .lte('fecha_despacho', `${sumarDias(hasta, 1)}T23:59:59.999Z`);
      if (origenIds !== null) query = query.in('origen_id', origenIds);

      const filas = await obtenerTodasLasFilas<TrasladoRawRow>(
        query.order('fecha_despacho', { ascending: true }).order('id', { ascending: true }),
        (error) => console.error('Error al listar traslados despachados:', error)
      );
      return (filas ?? []).map(mapTraslado);
    } catch (err) {
      console.error('Error en getTrasladosDespachados:', err);
      return [];
    }
  }

  /** Traslados que llegan a la sucursal indicada (JL destino o admin). */
  /** Traslados que salen de la sucursal o llegan a ella (vista del Jefe de Local). */
  static async getTrasladosDeSucursal(sucursalId: number): Promise<TrasladoInterno[]> {
    if (!Number.isInteger(sucursalId)) return [];
    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from('traslado_interno')
        .select(TRASLADO_SELECT)
        .or(`origen_id.eq.${sucursalId},destino_id.eq.${sucursalId}`)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error al listar traslados de la sucursal:', error);
        return [];
      }
      return ((data || []) as unknown as TrasladoRawRow[]).map(mapTraslado);
    } catch (err) {
      console.error('Error en getTrasladosDeSucursal:', err);
      return [];
    }
  }

  /**
   * R13: traslados internos en tránsito hacia las sucursales indicadas.
   * `null` = todas (administrador); una lista vacía = sin alcance.
   */
  static async getTrasladosEnTransitoHacia(sucursalIds: number[] | null): Promise<TrasladoInterno[]> {
    const ids = sucursalIds === null ? null : sucursalIds.filter((id) => Number.isInteger(id));
    if (ids !== null && ids.length === 0) return [];

    try {
      const admin = createAdminClient();
      let query = admin.from('traslado_interno').select(TRASLADO_SELECT).eq('estado', 'en_transito');
      if (ids !== null) query = query.in('destino_id', ids);
      const { data, error } = await query.order('fecha_despacho', { ascending: true });

      if (error) {
        console.error('Error al listar traslados en tránsito:', error);
        return [];
      }
      return ((data || []) as unknown as TrasladoRawRow[]).map(mapTraslado);
    } catch (err) {
      console.error('Error en getTrasladosEnTransitoHacia:', err);
      return [];
    }
  }

  static async getTrasladoById(id: string): Promise<TrasladoInterno | null> {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from('traslado_interno')
        .select(TRASLADO_SELECT)
        .eq('id', id)
        .maybeSingle();

      if (error || !data) return null;
      return mapTraslado(data as unknown as TrasladoRawRow);
    } catch (err) {
      console.error('Error en getTrasladoById:', err);
      return null;
    }
  }

  /**
   * Vehículos para un traslado: solo los que están en estado `liberado`
   * (inventario disponible), con búsqueda por patente o chasis, filtros por
   * sucursal y marca, y paginación. Marca `en_traslado_activo` a los que ya
   * integran un traslado pendiente/en tránsito para deshabilitarlos en la UI.
   *
   * La exclusión de reservados y vendidos, el orden (por chasis) y la
   * paginación los hace la RPC `fn_vehiculos_disponibles_traslado`. Si la
   * migración aún no está aplicada, usa la consulta anterior.
   */
  static async getVehiculosParaTraslado(
    q = '',
    page = 1,
    pageSize = 12,
    opciones?: { sucursalId?: number | null; marca?: string | null }
  ): Promise<VehiculosParaTrasladoResult> {
    page = Math.max(1, page);
    pageSize = Math.min(Math.max(1, pageSize), 100);
    const vacio: VehiculosParaTrasladoResult = { vehiculos: [], total: 0, page, pageSize, totalPages: 0 };
    try {
      const admin = createAdminClient();
      // Brecha 021: solo alfanuméricos y guiones.
      const seguro = sanitizarTerminoBusqueda(q.trim());

      const { data, error } = await admin.rpc('fn_vehiculos_disponibles_traslado', {
        p_busqueda: seguro || null,
        p_sucursal_id: opciones?.sucursalId || null,
        p_marca: opciones?.marca || null,
        p_limite: pageSize,
        p_desplazamiento: (page - 1) * pageSize,
      });

      let pagina: { filas: FilaVehiculoTraslado[]; total: number } | null;
      if (error && esFuncionInexistente(error)) {
        pagina = await this.getVehiculosParaTrasladoSinRpc(seguro, page, pageSize, opciones);
      } else if (error) {
        console.error('Error al listar vehículos para traslado:', error);
        pagina = null;
      } else {
        const filas = (data || []) as Array<FilaVehiculoTraslado & { total: number | string }>;
        pagina = { filas, total: filas.length > 0 ? Number(filas[0].total) : 0 };
      }

      if (!pagina) return vacio;
      const { filas, total } = pagina;

      const ids = filas.map((v) => v.id);
      const ocupados = new Set<string>();

      if (ids.length > 0) {
        const { data: enTraslado } = await admin
          .from('traslado_interno_vehiculo')
          .select('vehiculo_id, traslado:traslado_interno!inner(estado)')
          .in('vehiculo_id', ids)
          .in('traslado.estado', [...ESTADOS_ACTIVOS_TRASLADO]);

        for (const t of (enTraslado || []) as unknown as Array<{ vehiculo_id: string }>) {
          ocupados.add(t.vehiculo_id);
        }
      }

      return {
        vehiculos: filas.map((v) => ({
          id: v.id,
          chasis: v.chasis,
          patente: v.patente,
          marca: v.marca,
          modelo: v.modelo,
          anio: v.anio,
          color: v.color,
          ubicacion: v.ubicacion,
          ubicacion_nombre: v.ubicacion_nombre,
          en_traslado_activo: ocupados.has(v.id),
        })),
        total,
        page,
        pageSize,
        totalPages: total === 0 ? 0 : Math.max(1, Math.ceil(total / pageSize)),
      };
    } catch (err) {
      console.error('Error en getVehiculosParaTraslado:', err);
      return vacio;
    }
  }

  /**
   * Consulta anterior a `fn_vehiculos_disponibles_traslado` (solo mientras la
   * migración 20261020120000 no esté aplicada). Excluye con `not id in (...)`,
   * que se vuelve demasiado largo para la URL cuando hay muchos vendidos.
   */
  private static async getVehiculosParaTrasladoSinRpc(
    seguro: string,
    page: number,
    pageSize: number,
    opciones?: { sucursalId?: number | null; marca?: string | null }
  ): Promise<{ filas: FilaVehiculoTraslado[]; total: number } | null> {
    const admin = createAdminClient();

    // Vehículos NO trasladables: reservados en una solicitud activa o vendidos.
    const [reservados, vendidos] = await Promise.all([
      obtenerTodasLasFilas<{ vehiculo_id: string }>(
        admin
          .from('solicitud_vehiculo')
          .select('vehiculo_id, solicitud!inner(estado)')
          .eq('disponibilidad', 'reservado')
          .in('solicitud.estado', [...ESTADOS_BLOQUEAN_VEHICULO])
          .order('id', { ascending: true }),
        (error) => console.error('Error al consultar reservas activas:', error)
      ),
      obtenerTodasLasFilas<{ vehiculo_id: string }>(
        admin
          .from('solicitud_vehiculo')
          .select('vehiculo_id')
          .eq('disponibilidad', 'vendido')
          .order('id', { ascending: true }),
        (error) => console.error('Error al consultar vehículos vendidos:', error)
      ),
    ]);

    const excluidos = new Set<string>([
      ...(reservados ?? []).map((r) => r.vehiculo_id),
      ...(vendidos ?? []).map((v) => v.vehiculo_id),
    ]);

    let query = admin
      .from('vehiculo')
      .select(
        'id, chasis, patente, marca, modelo, anio, color, ubicacion, sucursal:ubicacion(nombre)',
        { count: 'exact' }
      );

    if (excluidos.size > 0) {
      query = query.not('id', 'in', `(${Array.from(excluidos).join(',')})`);
    }
    if (opciones?.sucursalId) {
      query = query.eq('ubicacion', opciones.sucursalId);
    }
    if (opciones?.marca) {
      query = query.eq('marca', opciones.marca);
    }
    if (seguro) {
      query = query.or(`patente.ilike.%${seguro}%,chasis.ilike.%${seguro}%`);
    }

    const { data, error, count } = await query
      .order('chasis', { ascending: true })
      .range((page - 1) * pageSize, page * pageSize - 1);

    if (error) {
      console.error('Error al listar vehículos para traslado:', error);
      return null;
    }

    const filas = ((data || []) as unknown as Array<
      Omit<FilaVehiculoTraslado, 'ubicacion_nombre'> & { sucursal: { nombre: string | null } | null }
    >).map(({ sucursal, ...v }) => ({ ...v, ubicacion_nombre: sucursal?.nombre ?? null }));

    return { filas, total: count ?? 0 };
  }

  // ==========================================================================
  // QA #49 (decisión 2026-11-13): fotos y documentos de un traslado interno.
  // Mismas reglas que los de una solicitud (tipos, tamaño y firma del
  // contenido), en la tabla `traslado_documento` y el mismo bucket, bajo
  // `traslados/<id>/`.
  // ==========================================================================

  static async subirDocumentos(
    trasladoId: string,
    usuarioId: string,
    archivos: Array<{ nombre: string; tipo: string; tamano: number; buffer: ArrayBuffer }>
  ): Promise<{ success: boolean; subidos?: number; error?: string }> {
    try {
      if (!archivos.length) return { success: false, error: 'No se seleccionaron archivos.' };
      const actual = await TrasladoService.getTrasladoById(trasladoId);
      if (!actual) return { success: false, error: 'Traslado no encontrado.' };
      if (actual.estado === 'cancelado') {
        return { success: false, error: 'El traslado está cancelado: ya no admite documentos.' };
      }
      for (const a of archivos) {
        if (a.tamano <= 0) return { success: false, error: `El archivo "${a.nombre}" está vacío.` };
        if (a.tamano > TAMANO_MAXIMO_DOCUMENTO) {
          return { success: false, error: `El archivo "${a.nombre}" supera el máximo de 10 MB.` };
        }
        const errorContenido = validarContenidoArchivo(a.nombre, a.tipo, a.buffer);
        if (errorContenido) return { success: false, error: errorContenido };
      }

      const admin = createAdminClient();
      const subidos: string[] = [];
      try {
        for (const a of archivos) {
          const nombreLimpio = a.nombre.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
          const ruta = `traslados/${trasladoId}/${crypto.randomUUID()}-${nombreLimpio}`;
          const { error: eSub } = await admin.storage.from(BUCKET_DOCUMENTOS).upload(ruta, a.buffer, {
            contentType: a.tipo,
            upsert: false,
          });
          if (eSub) throw eSub;
          subidos.push(ruta);

          const { error: eRow } = await admin.from('traslado_documento').insert({
            traslado_id: trasladoId,
            nombre_archivo: a.nombre.slice(0, 255),
            tipo_mime: a.tipo,
            tamano_bytes: a.tamano,
            ruta_storage: ruta,
            subido_por: usuarioId,
          });
          if (eRow) throw eRow;

          await SolicitudesService.registrarAuditoria(usuarioId, 'traslado_interno', trasladoId, 'subir_documento', null, {
            nombre_archivo: a.nombre,
            ruta_storage: ruta,
          });
        }
        return { success: true, subidos: subidos.length };
      } catch (err) {
        if (subidos.length) await admin.storage.from(BUCKET_DOCUMENTOS).remove(subidos);
        return { success: false, error: mensajeErrorUsuario(err, 'Error al subir los documentos') };
      }
    } catch (err: unknown) {
      return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al subir documentos') };
    }
  }

  static async getDocumentos(trasladoId: string): Promise<DocumentoTraslado[]> {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from('traslado_documento')
        .select('id, traslado_id, nombre_archivo, tipo_mime, tamano_bytes, ruta_storage, subido_por, created_at, usuario:subido_por(nombre, apellido)')
        .eq('traslado_id', trasladoId)
        .order('created_at', { ascending: true });
      if (error || !data) return [];
      return (data as unknown as Array<DocumentoTraslado & { usuario: { nombre: string; apellido: string } | null }>).map(
        ({ usuario, ...d }) => ({
          ...d,
          subido_por_nombre: usuario ? `${usuario.nombre} ${usuario.apellido}`.trim() : null,
        })
      );
    } catch (err) {
      console.error('Error en getDocumentos (traslado):', err);
      return [];
    }
  }

  /** Enlaces firmados (10 min) para ver imágenes y PDF sin descargarlos: { [documentoId]: url }. */
  static async getURLsVistaPrevia(trasladoId: string): Promise<Record<string, string>> {
    try {
      const docs = (await TrasladoService.getDocumentos(trasladoId)).filter((d) => admiteVistaPrevia(d.tipo_mime));
      if (docs.length === 0) return {};
      const admin = createAdminClient();
      const { data, error } = await admin.storage
        .from(BUCKET_DOCUMENTOS)
        .createSignedUrls(docs.map((d) => d.ruta_storage), 600);
      if (error || !data) {
        if (error) console.error('Error al firmar vistas previas (traslado):', error);
        return {};
      }
      const porRuta = new Map(data.filter((f) => f.signedUrl && !f.error).map((f) => [f.path, f.signedUrl]));
      const urls: Record<string, string> = {};
      for (const d of docs) {
        const url = porRuta.get(d.ruta_storage);
        if (url) urls[d.id] = url;
      }
      return urls;
    } catch (err) {
      console.error('Error en getURLsVistaPrevia (traslado):', err);
      return {};
    }
  }

  /** Traslado al que pertenece un documento (para validar el acceso). */
  static async getTrasladoIdDeDocumento(documentoId: string): Promise<string | null> {
    const admin = createAdminClient();
    const { data } = await admin.from('traslado_documento').select('traslado_id').eq('id', documentoId).maybeSingle();
    return (data as { traslado_id: string } | null)?.traslado_id ?? null;
  }

  /** Descarga como adjunto (enlace de 5 minutos), igual que los de solicitud. */
  static async getURLDescarga(documentoId: string): Promise<{ success: boolean; url?: string; error?: string }> {
    try {
      const admin = createAdminClient();
      const { data: doc, error } = await admin
        .from('traslado_documento')
        .select('ruta_storage, nombre_archivo')
        .eq('id', documentoId)
        .single();
      if (error || !doc) return { success: false, error: 'El documento no existe.' };
      const { data: firma, error: eFirma } = await admin.storage
        .from(BUCKET_DOCUMENTOS)
        .createSignedUrl(doc.ruta_storage, 300, { download: doc.nombre_archivo || true });
      if (eFirma || !firma?.signedUrl) return { success: false, error: 'No se pudo generar el enlace de descarga.' };
      return { success: true, url: firma.signedUrl };
    } catch (err: unknown) {
      return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al generar la descarga') };
    }
  }
}
