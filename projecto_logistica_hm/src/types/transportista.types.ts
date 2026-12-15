/**
 * Transportista que realiza un traslado (`public.transportista`). El RUT se
 * guarda normalizado: `12345678-9` (ver `lib/rut.ts`).
 */
export interface Transportista {
  id: string;
  nombre: string;
  rut: string;
  activo: boolean;
}

/** Lo que se muestra junto a una solicitud o traslado. */
export type TransportistaResumen = Pick<Transportista, 'id' | 'nombre' | 'rut'>;

/**
 * R10: camión de una empresa de transporte (`public.camion`). La patente se
 * guarda normalizada (`ABCD12`, ver `lib/patente.ts`).
 */
export interface Camion {
  id: string;
  patente: string;
  transportista_id: string;
  /** Transportista (conductor) habitual del camión. */
  conductor_nombre: string | null;
  activo: boolean;
}

/** Empresa de transporte (`public.transportista`) con sus camiones. */
export interface EmpresaTransporte extends Transportista {
  camiones: Camion[];
}

/**
 * R10: transporte que Logística indica al despachar una solicitud o un
 * traslado interno. Solo la empresa es obligatoria (2026-12-15).
 */
export interface AsignacionTransporte {
  transportistaId: string;
  /** Camión de esa empresa (opcional). */
  patente: string | null;
  /** Conductor del viaje (opcional). */
  conductorNombre: string | null;
}

/** Datos de transporte guardados en la solicitud o el traslado. */
export interface DatosTransporte {
  transportista_id: string;
  patente_camion: string | null;
  conductor_nombre: string | null;
}

/** Lo que se indica al despachar una solicitud o un traslado interno: se guarda en `guia_despacho`. */
export interface DatosDespacho {
  numeroGuia: string;
  transporte: AsignacionTransporte | null;
}
