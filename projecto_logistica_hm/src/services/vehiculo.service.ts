import { createAdminClient } from '@/lib/supabase/admin';
import { randomUUID } from 'crypto';
import { Vehiculo, VehiculoConDisponibilidad, VehiculoEnSucursal, CreateVehiculoInput, UpdateVehiculoInput, type ImportacionStock } from '@/types/vehiculo.types';
import { OrganizacionService } from '@/services/organizacion.service';
import type { SupabaseClient } from '@supabase/supabase-js';
import { mensajeErrorUsuario } from '@/lib/errores';
import {
  MOTIVO_DUPLICADO_INVENTARIO,
  MOTIVO_SIN_CHASIS,
  motivoChasisNoValido,
  motivoDuplicadoEnArchivo,
  type FilaDetalleImportacion,
} from '@/lib/detalleImportacion';
import { enLotes, obtenerTodasLasFilas } from '@/lib/paginacion';
import { celda, columnasStock, esChasisValido, separarMarca, tieneColumnasMinimas } from '@/lib/importStock';
import { LIMITE_IMPORTACIONES_LISTADAS, mensajeErrorReversion } from '@/lib/reversionImportacion';
import {
  TAMANO_GRUPO_IDS,
  bloqueosDesdeVinculos,
  clasificarCambioUbicacion,
  validarCambioUbicacion,
  type Omitido,
  type VehiculoUbicacion,
} from '@/lib/ubicacionMasiva';

export interface ResultadoCambioUbicacion {
  success: boolean;
  /** Vehículos movidos, con su ubicación anterior. */
  movidos: VehiculoUbicacion[];
  omitidos: Omitido[];
  error?: string;
}

const SELECT_IMPORTACION =
  'id, usuario_id, archivo, total, importados, duplicados, errores, created_at, revertida_at, vehiculos_eliminados, vehiculos_conservados, ' +
  'autor:usuario!importacion_stock_usuario_fkey(nombre, apellido), ' +
  'revertidor:usuario!importacion_stock_revertida_por_fkey(nombre, apellido), ' +
  'vehiculo(count)';

type PersonaImportacion = { nombre: string | null; apellido: string | null } | null;

export interface FilaImportacion {
  id: string;
  usuario_id: string | null;
  archivo: string | null;
  total: number | null;
  importados: number | null;
  duplicados: number | null;
  errores: number | null;
  created_at: string;
  revertida_at: string | null;
  vehiculos_eliminados: number | null;
  vehiculos_conservados: number | null;
  autor: PersonaImportacion;
  revertidor: PersonaImportacion;
  vehiculo: Array<{ count: number }> | null;
}

function nombrePersona(p: PersonaImportacion): string | null {
  return p ? `${p.nombre ?? ''} ${p.apellido ?? ''}`.trim() || null : null;
}

/** Fila de `importacion_stock` (con sus embeds) al tipo de la app. */
export function mapImportacion(r: FilaImportacion): ImportacionStock {
  return {
    id: r.id,
    usuario_id: r.usuario_id ?? null,
    usuario_nombre: nombrePersona(r.autor),
    archivo: r.archivo ?? null,
    total: Number(r.total ?? 0),
    importados: Number(r.importados ?? 0),
    duplicados: Number(r.duplicados ?? 0),
    errores: Number(r.errores ?? 0),
    created_at: r.created_at,
    revertida_at: r.revertida_at ?? null,
    revertida_por_nombre: nombrePersona(r.revertidor),
    vehiculos_eliminados: r.vehiculos_eliminados ?? null,
    vehiculos_conservados: r.vehiculos_conservados ?? null,
    vehiculos_actuales: Number(r.vehiculo?.[0]?.count ?? 0),
  };
}

export class VehiculoService {
  /**
   * Obtiene la lista completa de vehículos con su estado de disponibilidad
   */
  static async getVehiculos(): Promise<VehiculoConDisponibilidad[]> {
    try {
      const admin = createAdminClient();
      const query = admin
        .from('vehiculo')
        .select(`
          *,
          sucursal!vehiculo_ubicacion_fkey(nombre),
          solicitud_vehiculo!solicitud_vehiculo_vehiculo_fk (
            id,
            solicitud_id,
            disponibilidad
          )
        `)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true });

      const data = await this.fetchAllRowsPaginated(query, (error) => {
        console.error('Error al listar vehículos:', error);
      });

      const vehiculos = this.deduplicarPorId(data ?? []).map((v) => {
        const sv = v.solicitud_vehiculo as Array<{ solicitud_id: string; disponibilidad: string }> | null;
        const reservaActiva = sv?.find((s) => s.disponibilidad === 'reservado');
        const vendido = !reservaActiva && (sv?.some((s) => s.disponibilidad === 'vendido') || false);
        const sucursalUbicacion = v.sucursal as { nombre?: string | null } | null;

        return {
          id: v.id as string,
          chasis: v.chasis as string,
          patente: (v.patente as string | null) ?? null,
          tipo_vehiculo: (v.tipo_vehiculo as string | null) ?? null,
          marca_codigo: (v.marca_codigo as string | null) ?? null,
          marca: v.marca as string,
          modelo: v.modelo as string,
          idv: (v.idv as string | null) ?? null,
          anio: (v.anio as number | null) ?? null,
          color: v.color as string | null,
          precio: v.precio as number | null,
          ubicacion: v.ubicacion as number | null,
          ubicacion_nombre: sucursalUbicacion?.nombre || null,
          created_at: v.created_at as string,
          updated_at: v.updated_at as string,
          estado_disponibilidad: reservaActiva ? 'reservado' : vendido ? 'vendido' : 'liberado',
          solicitud_id: reservaActiva?.solicitud_id || null,
        } as VehiculoConDisponibilidad;
      });

      return vehiculos;
    } catch (err) {
      console.error('Error en getVehiculos:', err);
      return [];
    }
  }

  /**
   * Recupera TODAS las filas de una consulta paginando de a mil.
   * Supabase/PostgREST limita cada petición a 1000 filas (aunque se pida
   * `limit(100000)`), por lo que se itera con `.range()`.
   *
   * La consulta DEBE venir ordenada por una columna única (típicamente `id`) como
   * desempate: `range()` es un `OFFSET/LIMIT`, y si el `ORDER BY` no es un orden
   * total (por ejemplo `created_at`, donde las importaciones masivas comparten
   * timestamp) Postgres puede devolver la misma fila en dos páginas y saltarse
   * otra, provocando `id` duplicados.
   *
   * Devuelve `null` si alguna página falla (tras notificar a `onError`).
   */
  private static async fetchAllRowsPaginated(
    query: {
      range: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    },
    onError: (error: { message: string }) => void,
  ): Promise<Array<Record<string, unknown>> | null> {
    return obtenerTodasLasFilas(query, onError);
  }

  /**
   * Elimina filas repetidas por `id`, conservando la primera aparición.
   * Red de seguridad ante Insights no deterministas o inserciones concurrentes
   * durante la paginación: evita `key` duplicadas en las listas de la UI y
   * conteos inflados.
   */
  private static deduplicarPorId(filas: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
    const vistos = new Set<string>();
    return filas.filter((f) => {
      const id = f.id as string | undefined;
      if (id === undefined) return true;
      if (vistos.has(id)) return false;
      vistos.add(id);
      return true;
    });
  }

  /**
   * R4 (2026-11-11): vehículos que están físicamente en una sucursal, con su
   * estado (disponible o reservado), para el panel de Slots. Paginado.
   */
  static async getVehiculosEnSucursal(sucursalId: number): Promise<VehiculoEnSucursal[]> {
    try {
      const admin = createAdminClient();
      const filas = await this.fetchAllRowsPaginated(
        admin
          .from('vehiculo')
          .select('id, chasis, patente, marca, modelo, color, idv, solicitud_vehiculo!solicitud_vehiculo_vehiculo_fk(disponibilidad)')
          .eq('ubicacion', sucursalId)
          .order('chasis', { ascending: true })
          .order('id', { ascending: true }),
        (error) => console.error('Error al listar vehículos de la sucursal:', error)
      );
      return this.deduplicarPorId(filas ?? []).map((v) => {
        const vinculos = (v.solicitud_vehiculo as Array<{ disponibilidad: string }> | null) ?? [];
        return {
          id: v.id as string,
          chasis: v.chasis as string,
          patente: (v.patente as string | null) ?? null,
          marca: v.marca as string,
          modelo: v.modelo as string,
          color: (v.color as string | null) ?? null,
          idv: (v.idv as string | null) ?? null,
          reservado: vinculos.some((s) => s.disponibilidad === 'reservado'),
        };
      });
    } catch (err) {
      console.error('Error en getVehiculosEnSucursal:', err);
      return [];
    }
  }

  /**
   * Obtiene las marcas únicas registradas en la base de datos
   */
  static async getMarcas(): Promise<string[]> {
    try {
      const admin = createAdminClient();
      const query = admin.from('vehiculo').select('marca').order('marca').order('id', { ascending: true });

      const data = await this.fetchAllRowsPaginated(query, (error) => {
        console.error('Error al obtener marcas:', error);
      });
      if (data === null) return [];

      const marcasUnicas = [...new Set(data.map((v) => v.marca as string))];
      return marcasUnicas;
    } catch (err) {
      console.error('Error en getMarcas:', err);
      return [];
    }
  }

  /**
   * Verifica la disponibilidad de un vehículo específico
   */
  /**
   * R2: vehículos que van en camino, con el nombre de su destino. Incluye las
   * solicitudes en tránsito y los traslados internos en tránsito. Devuelve un
   * objeto `vehiculo_id -> destino` (serializable para el cliente).
   */
  static async getDestinosEnTransito(): Promise<Record<string, string>> {
    const destinos: Record<string, string> = {};
    try {
      const admin = createAdminClient();
      const [solicitudes, traslados] = await Promise.all([
        admin
          .from('solicitud_vehiculo')
          .select(
            'vehiculo_id, solicitud!inner(estado, titulo_evento, destino:sucursal!solicitud_sucursal_destino_fkey(nombre), origen:sucursal!solicitud_sucursal_fkey(nombre))'
          )
          .eq('disponibilidad', 'reservado')
          .eq('solicitud.estado', 'en_transito'),
        admin
          .from('traslado_interno_vehiculo')
          .select('vehiculo_id, traslado:traslado_interno!inner(estado, destino:sucursal!traslado_interno_destino_id_fkey(nombre))')
          .eq('disponibilidad', 'reservado')
          .eq('traslado.estado', 'en_transito'),
      ]);

      if (solicitudes.error) console.error('Error al consultar solicitudes en tránsito:', solicitudes.error);
      if (traslados.error) console.error('Error al consultar traslados en tránsito:', traslados.error);

      type Nombre = { nombre: string | null } | Array<{ nombre: string | null }> | null;
      const nombre = (n: Nombre) => (Array.isArray(n) ? n[0]?.nombre : n?.nombre) ?? null;
      const uno = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);

      for (const fila of (solicitudes.data ?? []) as Array<{
        vehiculo_id: string;
        solicitud: { titulo_evento: string | null; destino: Nombre; origen: Nombre } | Array<{ titulo_evento: string | null; destino: Nombre; origen: Nombre }> | null;
      }>) {
        const sol = uno(fila.solicitud);
        if (!sol) continue;
        destinos[fila.vehiculo_id] = nombre(sol.destino) ?? sol.titulo_evento ?? nombre(sol.origen) ?? 'Destino sin nombre';
      }
      for (const fila of (traslados.data ?? []) as Array<{
        vehiculo_id: string;
        traslado: { destino: Nombre } | Array<{ destino: Nombre }> | null;
      }>) {
        const t = uno(fila.traslado);
        if (!t) continue;
        destinos[fila.vehiculo_id] = nombre(t.destino) ?? 'Destino sin nombre';
      }
      return destinos;
    } catch (err) {
      console.error('Error en getDestinosEnTransito:', err);
      return destinos;
    }
  }

  /** Fila del vehículo tal como está en la BD (para auditar el "antes"). */
  static async getVehiculoById(id: string): Promise<Vehiculo | null> {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin.from('vehiculo').select('*').eq('id', id).maybeSingle();
      if (error || !data) return null;
      return data as Vehiculo;
    } catch (err) {
      console.error('Error en getVehiculoById:', err);
      return null;
    }
  }

  /**
   * Motivo por el que no se puede editar ni eliminar un vehículo que está en
   * un traslado interno sin terminar, o null si no está en ninguno.
   */
  static async errorEnTraslado(id: string): Promise<string | null> {
    const { data, error } = await createAdminClient()
      .from('traslado_interno_vehiculo')
      .select('id, traslado:traslado_interno!inner(estado)')
      .eq('vehiculo_id', id)
      .eq('disponibilidad', 'reservado')
      .in('traslado.estado', ['pendiente', 'en_transito'])
      .limit(1);
    if (error) return mensajeErrorUsuario(error, 'No se pudo verificar si el vehículo está en un traslado interno.');
    return (data ?? []).length > 0
      ? 'El vehículo está en un traslado interno pendiente o en tránsito: no se puede modificar ni eliminar hasta que termine.'
      : null;
  }

  static async verificarDisponibilidad(id: string): Promise<{
    reservado: boolean;
    vendido: boolean;
    solicitud_id?: string;
  }> {
    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from('solicitud_vehiculo')
        .select('solicitud_id, disponibilidad')
        .eq('vehiculo_id', id);

      if (error) {
        console.error('Error al verificar disponibilidad:', error);
        return { reservado: false, vendido: false };
      }

      const reservaActiva = (data || []).find((s) => s.disponibilidad === 'reservado');
      const vendido = (data || []).some((s) => s.disponibilidad === 'vendido');

      return {
        reservado: !!reservaActiva,
        vendido,
        solicitud_id: reservaActiva?.solicitud_id,
      };
    } catch (err) {
      console.error('Error en verificarDisponibilidad:', err);
      return { reservado: false, vendido: false };
    }
  }

  /**
   * Fase G: mueve varios vehículos a una sucursal. Omite (con el motivo) los
   * reservados en una solicitud activa, los entregados al cliente, los que
   * están en un traslado interno pendiente o en tránsito y los que ya están
   * en esa sucursal. Consulta y actualiza en grupos de ids para no alargar la
   * URL; el recálculo de slots lo hace el trigger por sentencia.
   */
  static async cambiarUbicacionMasiva(ids: string[], sucursalId: number): Promise<ResultadoCambioUbicacion> {
    const unicos = [...new Set(ids.filter(Boolean))];
    const errorValidacion = validarCambioUbicacion(unicos, sucursalId);
    if (errorValidacion) return { success: false, movidos: [], omitidos: [], error: errorValidacion };

    try {
      const admin = createAdminClient();
      const { data: sucursal } = await admin.from('sucursal').select('id').eq('id', sucursalId).maybeSingle();
      if (!sucursal) return { success: false, movidos: [], omitidos: [], error: 'La sucursal elegida no existe.' };

      const vehiculos: VehiculoUbicacion[] = [];
      const vinculosSolicitud: Array<{ vehiculo_id: string; disponibilidad: string }> = [];
      const vinculosTraslado: Array<{ vehiculo_id: string }> = [];
      for (const grupo of enLotes(unicos, TAMANO_GRUPO_IDS)) {
        const [v, sv, tv] = await Promise.all([
          admin.from('vehiculo').select('id, chasis, ubicacion').in('id', grupo),
          admin
            .from('solicitud_vehiculo')
            .select('vehiculo_id, disponibilidad')
            .in('vehiculo_id', grupo)
            .in('disponibilidad', ['reservado', 'vendido']),
          admin
            .from('traslado_interno_vehiculo')
            .select('vehiculo_id')
            .in('vehiculo_id', grupo)
            .eq('disponibilidad', 'reservado'),
        ]);
        const error = v.error || sv.error || tv.error;
        if (error) {
          return { success: false, movidos: [], omitidos: [], error: mensajeErrorUsuario(error, 'No se pudieron leer los vehículos.') };
        }
        vehiculos.push(...((v.data as VehiculoUbicacion[] | null) ?? []));
        vinculosSolicitud.push(...((sv.data as Array<{ vehiculo_id: string; disponibilidad: string }> | null) ?? []));
        vinculosTraslado.push(...((tv.data as Array<{ vehiculo_id: string }> | null) ?? []));
      }

      const { mover, omitidos } = clasificarCambioUbicacion(
        unicos,
        vehiculos,
        bloqueosDesdeVinculos(vinculosSolicitud, vinculosTraslado),
        sucursalId
      );

      const movidos: VehiculoUbicacion[] = [];
      for (const grupo of enLotes(mover, TAMANO_GRUPO_IDS)) {
        const { error } = await admin
          .from('vehiculo')
          .update({ ubicacion: sucursalId })
          .in('id', grupo.map((v) => v.id));
        if (error) {
          const motivo = mensajeErrorUsuario(error, 'No se pudo actualizar.');
          omitidos.push(...grupo.map((v) => ({ id: v.id, chasis: v.chasis, motivo })));
        } else {
          movidos.push(...grupo);
        }
      }

      return { success: true, movidos, omitidos };
    } catch (err: unknown) {
      return { success: false, movidos: [], omitidos: [], error: mensajeErrorUsuario(err, 'Error inesperado al cambiar la ubicación') };
    }
  }

  /**
   * Id de cada chasis (VIN) que existe en el inventario, en mayúsculas.
   * Consulta en grupos para no alargar la URL.
   */
  static async idsPorChasis(
    chasis: string[]
  ): Promise<{ ids: Map<string, string>; ubicaciones: Map<string, number | null>; error?: string }> {
    const ids = new Map<string, string>();
    // Ubicación actual de cada VIN: el listado completo la usa para saltar las filas sin cambio.
    const ubicaciones = new Map<string, number | null>();
    try {
      const admin = createAdminClient();
      const unicos = [...new Set(chasis.map((c) => c.trim().toUpperCase()).filter(Boolean))];
      for (const grupo of enLotes(unicos, TAMANO_GRUPO_IDS)) {
        const { data, error } = await admin.from('vehiculo').select('id, chasis, ubicacion').in('chasis', grupo);
        if (error) return { ids, ubicaciones, error: mensajeErrorUsuario(error, 'No se pudieron leer los vehículos.') };
        for (const v of (data ?? []) as Array<{ id: string; chasis: string; ubicacion?: number | null }>) {
          ids.set(v.chasis.toUpperCase(), v.id);
          ubicaciones.set(v.chasis.toUpperCase(), v.ubicacion ?? null);
        }
      }
      return { ids, ubicaciones };
    } catch (err: unknown) {
      return { ids, ubicaciones, error: mensajeErrorUsuario(err, 'No se pudieron leer los vehículos.') };
    }
  }

  /**
   * Crea un nuevo vehículo
   */
  static async createVehiculo(input: CreateVehiculoInput): Promise<{
    success: boolean;
    vehiculo?: Vehiculo;
    error?: string;
  }> {
    try {
      const admin = createAdminClient();
      const cleanChasis = input.chasis.trim().toUpperCase();
      const cleanPatente = input.patente?.trim().toUpperCase() || null;
      const cleanMarca = input.marca.trim();
      const cleanModelo = input.modelo.trim();

      // Validar chasis (17 caracteres alfanuméricos)
      if (!/^[A-Z0-9]{17}$/i.test(cleanChasis)) {
        return {
          success: false,
          error: 'El chasis debe tener exactamente 17 caracteres alfanuméricos.',
        };
      }

      // Validar patente opcional (formato chileno: XXXX-XX o XXXX-XXXX)
      if (cleanPatente !== null && !/^[A-Z]{4}-[0-9]{2,4}$/i.test(cleanPatente)) {
        return {
          success: false,
          error: 'La patente debe tener el formato XXXX-XX o XXXX-XXXX (letras y guión).',
        };
      }

      // Verificar chasis duplicado
      const { data: existingChasis } = await admin
        .from('vehiculo')
        .select('id')
        .eq('chasis', cleanChasis)
        .maybeSingle();

      if (existingChasis) {
        return {
          success: false,
          error: `Ya existe un vehículo con el chasis ${cleanChasis}.`,
        };
      }

      // Verificar patente duplicada (solo si se entrega patente)
      if (cleanPatente !== null) {
        const { data: existingPatente } = await admin
          .from('vehiculo')
          .select('id')
          .eq('patente', cleanPatente)
          .maybeSingle();

        if (existingPatente) {
          return {
            success: false,
            error: `Ya existe un vehículo con la patente ${cleanPatente}.`,
          };
        }
      }

      // Validar año (opcional: el Excel de stock no lo trae)
      const currentYear = new Date().getFullYear();
      if (input.anio != null && (input.anio < 1900 || input.anio > currentYear + 1)) {
        return {
          success: false,
          error: `El año debe estar entre 1900 y ${currentYear + 1}.`,
        };
      }

      // Validar precio (opcional)
      if (input.precio !== undefined && input.precio !== null && input.precio < 0) {
        return {
          success: false,
          error: 'El precio no puede ser un valor negativo.',
        };
      }

      // Insertar vehículo
      const newVehiculo = {
        chasis: cleanChasis,
        patente: cleanPatente,
        tipo_vehiculo: input.tipo_vehiculo?.trim() || null,
        marca_codigo: input.marca_codigo?.trim().toUpperCase() || null,
        marca: cleanMarca,
        modelo: cleanModelo,
        idv: input.idv?.trim() || null,
        anio: input.anio ?? null,
        color: input.color?.trim() || null,
        precio: input.precio ?? null,
        ubicacion: input.ubicacion ?? null,
      };

      const { data, error } = await admin
        .from('vehiculo')
        .insert(newVehiculo)
        .select()
        .single();

      if (error) {
        console.error('Error al crear vehículo:', error);
        return {
          success: false,
          error: mensajeErrorUsuario(error, 'Error al crear el vehículo.'),
        };
      }

      return {
        success: true,
        vehiculo: data as Vehiculo,
      };
    } catch (err: unknown) {
      const msg = mensajeErrorUsuario(err, 'Error inesperado al crear vehículo');
      return { success: false, error: msg };
    }
  }

  /**
   * Actualiza un vehículo existente
   */
  static async updateVehiculo(id: string, input: UpdateVehiculoInput): Promise<{
    success: boolean;
    vehiculo?: Vehiculo;
    error?: string;
  }> {
    try {
      const admin = createAdminClient();

      // Verificar disponibilidad
      const disponibilidad = await this.verificarDisponibilidad(id);
      if (disponibilidad.reservado) {
        return {
          success: false,
          error: 'No se puede modificar un vehículo que se encuentra reservado en una solicitud activa.',
        };
      }
      if (disponibilidad.vendido) {
        return {
          success: false,
          error: 'No se puede modificar un vehículo que ya fue entregado al cliente.',
        };
      }
      const errorTraslado = await VehiculoService.errorEnTraslado(id);
      if (errorTraslado) return { success: false, error: errorTraslado };

      const updateData: UpdateVehiculoInput = {};

      if (input.chasis !== undefined) {
        const cleanChasis = input.chasis.trim().toUpperCase();
        if (!/^[A-Z0-9]{17}$/i.test(cleanChasis)) {
          return {
            success: false,
            error: 'El chasis debe tener exactamente 17 caracteres alfanuméricos.',
          };
        }
        // Verificar duplicado
        const { data: existing } = await admin
          .from('vehiculo')
          .select('id')
          .eq('chasis', cleanChasis)
          .neq('id', id)
          .maybeSingle();
        if (existing) {
          return { success: false, error: `Ya existe otro vehículo con el chasis ${cleanChasis}.` };
        }
        updateData.chasis = cleanChasis;
      }

      if (input.patente !== undefined) {
        const cleanPatente = input.patente?.trim().toUpperCase() || null;
        if (cleanPatente !== null) {
          if (!/^[A-Z]{4}-[0-9]{2,4}$/i.test(cleanPatente)) {
            return {
              success: false,
              error: 'La patente debe tener el formato XXXX-XX o XXXX-XXXX.',
            };
          }
          // Verificar duplicado
          const { data: existing } = await admin
            .from('vehiculo')
            .select('id')
            .eq('patente', cleanPatente)
            .neq('id', id)
            .maybeSingle();
          if (existing) {
            return { success: false, error: `Ya existe otro vehículo con la patente ${cleanPatente}.` };
          }
        }
        updateData.patente = cleanPatente;
      }

      if (input.marca !== undefined) updateData.marca = input.marca.trim();
      if (input.modelo !== undefined) updateData.modelo = input.modelo.trim();
      if (input.tipo_vehiculo !== undefined) updateData.tipo_vehiculo = input.tipo_vehiculo?.trim() || null;
      if (input.marca_codigo !== undefined) updateData.marca_codigo = input.marca_codigo?.trim().toUpperCase() || null;
      if (input.idv !== undefined) updateData.idv = input.idv?.trim() || null;
      if (input.color !== undefined) updateData.color = input.color?.trim() || null;

      if (input.precio !== undefined) {
        if (input.precio !== null && input.precio < 0) {
          return {
            success: false,
            error: 'El precio no puede ser un valor negativo.',
          };
        }
        updateData.precio = input.precio;
      }

      if (input.anio !== undefined) {
        const currentYear = new Date().getFullYear();
        if (input.anio !== null && (input.anio < 1900 || input.anio > currentYear + 1)) {
          return { success: false, error: `El año debe estar entre 1900 y ${currentYear + 1}.` };
        }
        updateData.anio = input.anio;
      }

      if (input.ubicacion !== undefined) {
        updateData.ubicacion = input.ubicacion ?? null;
      }

      const { data, error } = await admin
        .from('vehiculo')
        .update(updateData)
        .eq('id', id)
        .select()
        .single();

      if (error) {
        console.error('Error al actualizar vehículo:', error);
        return { success: false, error: mensajeErrorUsuario(error, 'Error al actualizar el vehículo.') };
      }

      return { success: true, vehiculo: data as Vehiculo };
    } catch (err: unknown) {
      const msg = mensajeErrorUsuario(err, 'Error inesperado al actualizar vehículo');
      return { success: false, error: msg };
    }
  }

  /**
   * Elimina un vehículo
   */
  static async deleteVehiculo(id: string): Promise<{
    success: boolean;
    error?: string;
  }> {
    try {
      const admin = createAdminClient();

      // Verificar disponibilidad
      const disponibilidad = await this.verificarDisponibilidad(id);
      if (disponibilidad.reservado) {
        return {
          success: false,
          error: 'No se puede eliminar un vehículo que se encuentra reservado en una solicitud activa.',
        };
      }
      if (disponibilidad.vendido) {
        return {
          success: false,
          error: 'No se puede eliminar un vehículo que ya fue entregado al cliente.',
        };
      }
      const errorTraslado = await VehiculoService.errorEnTraslado(id);
      if (errorTraslado) return { success: false, error: errorTraslado };

      const { error } = await admin
        .from('vehiculo')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Error al eliminar vehículo:', error);
        return { success: false, error: mensajeErrorUsuario(error, 'Error al eliminar el vehículo.') };
      }

      return { success: true };
    } catch (err: unknown) {
      const msg = mensajeErrorUsuario(err, 'Error inesperado al eliminar vehículo');
      return { success: false, error: msg };
    }
  }

  // ==========================================================================
  // IMPORTACION MASIVA DE STOCK (CSV)
  // ==========================================================================
  //
  // Formato esperado: Excel de stock o de compras (modelo_excel/*.xls), leido
  // por encabezado con src/lib/importStock.ts:
  //   (Tipo de vehículo: ya no va en la plantilla; si viene, se ignora)
  //   Marca            -> marca_codigo (HY, TO...; se asegura en el catalogo)
  //   Marca completa   -> marca (HYUNDAI); si falta, el nombre del catalogo
  //   Modelo, IDV, Color, Patente -> columnas del mismo nombre
  //   Chasis           -> chasis (17 caracteres; es la clave de duplicado)
  //   Ubicación        -> sucursal (codigo = sucursal.id o nombre); vacia = en viaje
  // Del formato anterior se aceptan C.comp (ubicacion), Fec.adj. (anio) y
  // P.V.D. (precio). Sin Fec.adj., anio queda NULL.

  static async importVehiculosCSV(
    textoCSV: string,
    opts?: { anioPorDefecto?: number; usuarioId?: string | null; archivo?: string | null }
  ): Promise<{
    success: boolean;
    /** Registro en `importacion_stock` (solo si se insertó algo): permite revertirla. */
    importacionId?: string;
    total?: number;
    importados?: number;
    duplicados?: number;
    errores?: number;
    marcasProcesadas?: number;
    /** Qué pasó con cada fila del archivo (2026-12-18): importado, duplicado, con error o no importado. */
    detalle?: FilaDetalleImportacion[];
    mensaje?: string;
    error?: string;
  }> {
    try {
      const admin = createAdminClient();
      const anioPorDefecto = opts?.anioPorDefecto ?? new Date().getFullYear();

      const registros = VehiculoService.parseCSVConFilas(textoCSV);
      const filas = registros.map((r) => r.celdas);
      if (filas.length === 0) {
        return { success: false, error: 'El archivo no contiene filas válidas.' };
      }

      const c = columnasStock(filas[0] || []);
      if (!tieneColumnasMinimas(c)) {
        return {
          success: false,
          error: 'El archivo debe contener al menos las columnas Marca, Modelo y Chasis.',
        };
      }

      const sucursales = await VehiculoService.resolverSucursales(admin);

      // Resolver marcas una sola vez (autocreando lo que falte con el nombre
      // de la columna "Marca completa")
      const nombresMarca = new Map<string, string>();
      filas.slice(1).forEach((r) => {
        const { codigo, nombre } = separarMarca(celda(r, c.marca), celda(r, c.marcaCompleta));
        if (codigo && (!nombresMarca.has(codigo) || (!nombresMarca.get(codigo) && nombre))) {
          nombresMarca.set(codigo, nombre);
        }
      });
      const marcasResueltas = new Map<string, string>();
      for (const [codigo, nombre] of nombresMarca) {
        marcasResueltas.set(codigo, await OrganizacionService.asegurarMarcaCodigo(codigo, nombre || undefined));
      }

      // Chasis ya existentes (paginado: evita el tope de 1000 filas por petición)
      const filasChasis = await this.fetchAllRowsPaginated(
        admin.from('vehiculo').select('chasis').order('id', { ascending: true }),
        (error) => console.error('Error al leer chasis existentes:', error),
      );
      const chasisExistentes = new Set<string>((filasChasis ?? []).map((v) => (v as { chasis: string }).chasis));

      let importados = 0;
      let duplicados = 0;
      let errores = 0;
      const pendientes: Record<string, unknown>[] = [];
      const erroresDetalle: string[] = [];
      // Detalle por fila; `detallePendientes` va en el mismo orden que `pendientes`.
      const detalle: FilaDetalleImportacion[] = [];
      const detallePendientes: FilaDetalleImportacion[] = [];
      /** Primera fila del archivo con cada chasis que se va a importar (para los repetidos). */
      const filaDeChasis = new Map<string, number>();

      for (const { fila: numeroFila, celdas: fila } of registros.slice(1)) {
        const chasis = celda(fila, c.chasis).toUpperCase();
        const base = {
          fila: numeroFila,
          chasis,
          marca: celda(fila, c.marcaCompleta) || celda(fila, c.marca),
          modelo: celda(fila, c.modelo),
          ubicacion: celda(fila, c.ubicacion),
        };
        if (!chasis) {
          errores++;
          erroresDetalle.push('Fila sin chasis');
          detalle.push({ ...base, categoria: 'error', motivo: MOTIVO_SIN_CHASIS });
          continue;
        }
        if (!esChasisValido(chasis)) {
          errores++;
          erroresDetalle.push(`Chasis no válido: ${chasis}`);
          detalle.push({ ...base, categoria: 'error', motivo: motivoChasisNoValido(chasis) });
          continue;
        }
        if (chasisExistentes.has(chasis)) {
          duplicados++;
          const filaOriginal = filaDeChasis.get(chasis);
          detalle.push({
            ...base,
            categoria: 'duplicado',
            motivo: filaOriginal != null ? motivoDuplicadoEnArchivo(filaOriginal) : MOTIVO_DUPLICADO_INVENTARIO,
          });
          continue;
        }

        // Sucursal origen (ubicacion)
        const codigoSucursal = celda(fila, c.ubicacion);
        let sucursalId: number | null = null;
        if (codigoSucursal) {
          // Primero el código exacto ("119B" es el acopio, no Lonquén 119A); después el número.
          sucursalId = sucursales.get(claveCodigoSucursal(codigoSucursal)) ?? null;
          const num = Number(codigoSucursal.replace(/\D/g, ''));
          if (sucursalId === null) sucursalId = sucursales.get(num) ?? null;
          if (sucursalId === null) {
            sucursalId = sucursales.get(String(codigoSucursal).toUpperCase()) ?? null;
          }
          if (sucursalId === null) {
            // Fallback por nombre
            const nombre = VehiculoService.normalizar(codigoSucursal);
            sucursalId = VehiculoService.findByNombre(sucursales, nombre);
          }
        }

        const marca = separarMarca(celda(fila, c.marca), celda(fila, c.marcaCompleta));
        const marcaNombre = marca.nombre || marcasResueltas.get(marca.codigo) || marca.codigo;
        const anio = c.fechaAdjudicacion >= 0
          ? VehiculoService.extraerAnio(celda(fila, c.fechaAdjudicacion), anioPorDefecto)
          : null;
        const precio = c.precio >= 0 ? VehiculoService.parsePrecio(celda(fila, c.precio)) : null;

        pendientes.push({
          chasis,
          patente: celda(fila, c.patente).toUpperCase() || null,
          marca_codigo: marca.codigo || null,
          marca: marcaNombre,
          modelo: celda(fila, c.modelo),
          idv: celda(fila, c.idv) || null,
          anio,
          color: celda(fila, c.color) || null,
          precio,
          ubicacion: sucursalId,
        });
        const filaImportada: FilaDetalleImportacion = { ...base, marca: marcaNombre || base.marca, categoria: 'importado', motivo: '' };
        detalle.push(filaImportada);
        detallePendientes.push(filaImportada);
        filaDeChasis.set(chasis, numeroFila);
        chasisExistentes.add(chasis);
        importados++;
      }

      // Registro de la importación (para poder revertirla): cada vehículo lleva su id.
      let importacionId: string | undefined;
      if (pendientes.length > 0) {
        importacionId = randomUUID();
        const { error } = await admin.from('importacion_stock').insert({
          id: importacionId,
          usuario_id: opts?.usuarioId ?? null,
          archivo: opts?.archivo?.trim().slice(0, 200) || null,
          total: filas.length - 1,
          importados: pendientes.length,
          duplicados,
          errores,
        });
        if (error) {
          console.error('Error al registrar la importación:', error);
          return { success: false, error: 'No se pudo registrar la importación. No se cargó ningún vehículo.' };
        }
        for (const p of pendientes) p.importacion_id = importacionId;
      }

      // Insertar en lotes
      let fallidos = 0;
      for (let i = 0; i < pendientes.length; i += 500) {
        const lote = pendientes.slice(i, i + 500);
        const { error } = await admin.from('vehiculo').insert(lote);
        if (error) {
          errores += lote.length;
          fallidos += lote.length;
          const motivo = mensajeErrorUsuario(error, `Error al importar el lote ${i / 500 + 1}.`);
          erroresDetalle.push(motivo);
          for (const f of detallePendientes.slice(i, i + 500)) {
            f.categoria = 'no_importado';
            f.motivo = `No se pudo guardar: ${motivo}`;
          }
        }
      }
      if (importacionId && fallidos > 0) {
        await admin
          .from('importacion_stock')
          .update({ importados: pendientes.length - fallidos, errores })
          .eq('id', importacionId);
      }

      return {
        success: errores < importados || importados === 0 ? true : false,
        importacionId,
        total: filas.length - 1,
        importados,
        duplicados,
        errores,
        marcasProcesadas: nombresMarca.size,
        detalle,
        mensaje:
          `Importación completada: ${importados} vehículos importados, ${duplicados} duplicados omitidos, ` +
          `${errores} errores${erroresDetalle.length > 0 ? ` (${erroresDetalle.slice(0, 5).join('; ')})` : ''}.`,
      };
    } catch (err: unknown) {
      const msg = mensajeErrorUsuario(err, 'Error inesperado al importar vehículos');
      return { success: false, error: msg };
    }
  }

  /**
   * Últimas importaciones de stock, con cuántos de sus vehículos siguen en el
   * inventario (lo que una reversión podría borrar).
   */
  static async listarImportaciones(limite = LIMITE_IMPORTACIONES_LISTADAS): Promise<ImportacionStock[]> {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('importacion_stock')
      .select(SELECT_IMPORTACION)
      .order('created_at', { ascending: false })
      .limit(limite);
    if (error) {
      console.error('Error al listar importaciones de stock:', error);
      throw new Error('No se pudieron cargar las importaciones.');
    }
    return ((data ?? []) as unknown as FilaImportacion[]).map(mapImportacion);
  }

  /** Una importación por id (null si no existe). */
  static async getImportacion(id: string): Promise<ImportacionStock | null> {
    const admin = createAdminClient();
    const { data, error } = await admin.from('importacion_stock').select(SELECT_IMPORTACION).eq('id', id).maybeSingle();
    if (error) {
      console.error('Error al leer la importación:', error);
      throw new Error('No se pudo leer la importación.');
    }
    return data ? mapImportacion(data as unknown as FilaImportacion) : null;
  }

  /**
   * Revierte una importación: borra sus vehículos que no se usan en ninguna
   * solicitud ni traslado y la marca como revertida, todo en una transacción
   * (`fn_revertir_importacion_stock`).
   */
  static async revertirImportacion(
    importacionId: string,
    usuarioId: string
  ): Promise<{ success: true; eliminados: number; conservados: number } | { success: false; error: string }> {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc('fn_revertir_importacion_stock', {
      p_importacion_id: importacionId,
      p_usuario_id: usuarioId,
    });
    if (error) {
      console.error('Error al revertir la importación:', error);
      return { success: false, error: mensajeErrorReversion(error.message) };
    }
    const fila = (Array.isArray(data) ? data[0] : data) as { eliminados?: number; conservados?: number } | null;
    return { success: true, eliminados: Number(fila?.eliminados ?? 0), conservados: Number(fila?.conservados ?? 0) };
  }

  // --------------------------------------------------------------------------
  // Helpers internos de importacion (visibles para testeo)
  // --------------------------------------------------------------------------

  static parseCSV(texto: string): string[][] {
    return VehiculoService.parseCSVConFilas(texto).map((r) => r.celdas);
  }

  /**
   * Como `parseCSV`, pero cada registro lleva su número de fila en el archivo
   * (contando las filas en blanco, que se omiten): lo usa el detalle de la importación.
   */
  static parseCSVConFilas(texto: string): Array<{ fila: number; celdas: string[] }> {
    const rows: string[][] = [];
    let current = '';
    let inQuotes = false;
    const cells: string[] = [];
    const delimitador = VehiculoService.detectarDelimitador(texto);

    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (inQuotes) {
        if (ch === '"') {
          if (texto[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimitador) {
        cells.push(current);
        current = '';
      } else if (ch === '\n') {
        cells.push(current);
        current = '';
        rows.push(cells.splice(0));
      } else if (ch !== '\r') {
        current += ch;
      }
    }
    if (current !== '' || cells.length > 0) {
      cells.push(current);
      rows.push(cells);
    }
    return rows
      .map((celdas, i) => ({ fila: i + 1, celdas }))
      .filter((r) => r.celdas.some((c) => c.trim() !== ''));
  }

  /** Detecta si el encabezado usa tabulaciones como separador principal (TSV). */
  private static detectarDelimitador(texto: string): string {
    const primeraLinea = texto.split('\n')[0] || '';
    const tabs = (primeraLinea.match(/\t/g) || []).length;
    const comas = (primeraLinea.match(/,/g) || []).length;
    return tabs > comas ? '\t' : ',';
  }

  /** Devuelve un mapa codigo -> id de sucursal (por código visible, id exacto y nombre normalizado). */
  private static async resolverSucursales(
    admin: SupabaseClient
  ): Promise<Map<string | number, number>> {
    const mapa = new Map<string | number, number>();
    const { data } = await admin.from('sucursal').select('id, codigo, nombre');
    for (const s of (data || []) as Array<{ id: number; codigo?: string | null; nombre: string | null }>) {
      mapa.set(Number(s.id), s.id);
      if (s.codigo) mapa.set(claveCodigoSucursal(s.codigo), s.id);
      if (s.nombre) {
        const nombreNormal = VehiculoService.normalizar(s.nombre);
        if (nombreNormal) mapa.set(nombreNormal, s.id);
        mapa.set(s.nombre.trim(), s.id);
      }
    }
    return mapa;
  }

  private static findByNombre(mapa: Map<string | number, number>, nombre: string): number | null {
    if (!nombre) return null;
    for (const [clave, id] of mapa.entries()) {
      if (String(clave).startsWith(nombre) || nombre.startsWith(String(clave))) return id;
    }
    return null;
  }

  private static normalizar(txt: string): string {
    return txt
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  /** Extrae el año desde la fecha (Excel serial, dd.mm.yyyy, yyyy-mm-dd, dd/mm/yyyy). */
  static extraerAnio(valor: string, porDefecto: number): number {
    const txt = (valor || '').trim();
    if (!txt) return porDefecto;

    // Serial Excel (numero entero de dias desde 1899-12-30)
    const num = Number(txt.replace(',', '.'));
    if (Number.isFinite(num) && /^\d{4,5}(\.\d+)?$/.test(txt.trim())) {
      const fecha = new Date(Math.round((num - 25569) * 86400 * 1000));
      if (!Number.isNaN(fecha.getTime())) {
        const y = fecha.getUTCFullYear();
        if (y > 1990 && y < 2100) return y;
      }
    }

    let m = txt.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) {
      const y = Number(m[1]);
      if (y > 1990 && y < 2100) return y;
    }

    m = txt.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (m) {
      const y = Number(m[3]);
      if (y > 1990 && y < 2100) return y;
    }

    return porDefecto;
  }

  /** Convierte "13,859,244.00" (o "13.859.244,00") a numero. */
  static parsePrecio(valor: string): number | null {
    const txt = (valor || '').trim();
    if (!txt) return null;
    const limpio = txt.replace(/[^\d.,-]/g, '');
    if (!limpio) return null;

    let normalizado: string;
    if (limpio.includes('.')) {
      // Formato chileno/us con punto de miles y coma decimal ("12.345,67") o
      // con punto decimal ("12,345.67")
      if (limpio.includes(',') && limpio.lastIndexOf('.') < limpio.lastIndexOf(',')) {
        normalizado = limpio.replace(/\./g, '').replace(',', '.');
      } else {
        normalizado = limpio.replace(/,/g, '');
      }
    } else if (limpio.includes(',')) {
      normalizado = limpio.replace(',', '.');
    } else {
      normalizado = limpio;
    }

    const n = Number(normalizado);
    return Number.isFinite(n) ? n : null;
  }
}

/** Clave del mapa de sucursales para un código visible ("119b " -> "codigo:119B"). */
export function claveCodigoSucursal(codigo: string): string {
  return `codigo:${codigo.trim().toUpperCase()}`;
}
