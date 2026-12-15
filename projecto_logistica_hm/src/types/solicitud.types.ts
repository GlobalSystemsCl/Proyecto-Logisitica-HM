import type {
  EstadoSolicitud,
  TipoSolicitud,
  VehiculoAsociado,
} from './sucursal.types';
import type { TransportistaResumen } from './transportista.types';

export type { EstadoSolicitud, TipoSolicitud, VehiculoAsociado };

export interface SolicitudLista {
  id: string;
  /** Sucursal de origen (id). */
  sucursal: number;
  /** Correlativo dentro de la sucursal de origen; el n° visible es `codigoSolicitud`. */
  numero: number | null;
  /** Código visible de la sucursal de origen al crear la solicitud ("101", "119B"). */
  codigo_sucursal?: string | null;
  sucursal_nombre: string | null;
  sucursal_destino: number | null;
  sucursal_destino_nombre: string | null;
  estado: EstadoSolicitud;
  tipo_solicitud: TipoSolicitud;
  posicion_prioridad: number | null;
  ejecutivo_id: string | null;
  ejecutivo_nombre: string | null;
  jefe_local_id: string | null;
  jefe_local_nombre: string | null;
  logistica_id: string | null;
  logistica_nombre: string | null;
  /** Quién inició la solicitud (ejecutivo, jefe de local o administrador). UI: "Iniciada por". */
  creado_por: string | null;
  creado_por_nombre: string | null;
  /** Empresa de transporte del traslado: sale del camión que indica Logística al programar. */
  transportista: TransportistaResumen | null;
  /** R10: patente del camión y transportista (conductor) usados (desde el 2026-11-11). */
  patente_camion: string | null;
  conductor_nombre: string | null;
  /** R1: venta de vehículos que ya están en la sucursal de destino (sin traslado ni Logística). */
  sin_traslado?: boolean;
  fecha_creacion: string | null;
  /** Fecha estimada de despacho (UI: "Fecha estimada"). La fija Logística al calendarizar. */
  fecha_tentativa_despacho: string | null;
  /** Fecha real de despacho (la fija Logística al pasar a `en_transito`). */
  fecha_despacho: string | null;
  fecha_entrega: string | null;
  /** Fecha/hora límite acordada. La propone el Ejecutivo y la confirma el JL al aprobar. */
  fecha_limite: string | null;
  /** Trazabilidad DEV 2: momento de la aprobación del Jefe Local. */
  fecha_confirmacion: string | null;
  /** Trazabilidad DEV 2: momento del despacho (inicio del tránsito). */
  fecha_inicio_transito: string | null;
  /** Trazabilidad DEV 2: momento de la recepción en la sucursal destino. */
  fecha_recepcion: string | null;
  /** Trazabilidad DEV 2: momento de la entrega al cliente final. */
  fecha_entrega_cliente: string | null;
  motivo_cancelacion: string | null;
  direccion_evento: string | null;
  titulo_evento: string | null;
  /** `sucursal.zona_id` — usado para filtrar el alcance de Logística. */
  sucursal_zona_id: number | null;
  /** Zona de la sucursal de destino (sin destino, en eventos: null). */
  sucursal_destino_zona_id?: number | null;
  vehiculos: VehiculoAsociado[];
}

export interface InsistenciaEntry {
  id: string;
  solicitud_id: string;
  usuario_id: string;
  usuario_nombre?: string | null;
  mensaje: string | null;
  created_at: string;
}

export interface CreateSolicitudInput {
  ejecutivo_id?: string | null;
  jefe_local_id?: string | null;
  estado?: SolicitudLista['estado'];
  sucursal: number;
  tipo_solicitud: TipoSolicitud;
  fecha_limite?: string | null;
  sucursal_destino?: number | null;
  direccion_evento?: string | null;
  titulo_evento?: string | null;
  observacion?: string | null;
}

export interface CreateSolicitudCompletaInput {
  tipo_solicitud: TipoSolicitud;
  sucursal: string;
  sucursal_destino?: string;
  fecha_limite?: string;
  vehiculo_id?: string;
  direccion_evento?: string;
  titulo_evento?: string;
}

export interface VehiculoInventario {
  id: string;
  chasis: string;
  patente: string;
  marca: string;
  modelo: string;
  anio: number;
  color: string | null;
  ubicacion: number | null;
  reservado_en_activa: boolean;
  /** Número visible (101-15) de la solicitud que lo tiene, si está ocupado. */
  solicitud_ocupante?: string | null;
  /** Número (T-15) del traslado interno que lo tiene, si está ocupado por uno. */
  traslado_ocupante?: string | null;
}

export interface ObservacionEntry {
  id: string;
  solicitud_id: string;
  usuario_id: string;
  usuario_nombre?: string | null;
  observacion: string;
  created_at: string;
}

export interface AuditoriaEntry {
  id: string;
  usuario_id: string;
  usuario_nombre?: string | null;
  entidad: string;
  entidad_id: string;
  accion: string;
  valor_anterior: unknown;
  valor_nuevo: unknown;
  created_at: string;
}

export interface DocumentoSolicitud {
  id: string;
  solicitud_id: string;
  nombre_archivo: string;
  tipo_mime: string;
  tamano_bytes: number;
  ruta_storage: string;
  subido_por: string | null;
  subido_por_nombre?: string | null;
  created_at: string;
}
