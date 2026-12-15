import { formatFecha } from '@/lib/fechas';

/**
 * Tiempos de traslado entre puntos (definidos por el cliente el 2026-12-04).
 * Fijan la fecha mínima de entrega que pueden proponer el ejecutivo al crear
 * una solicitud y el jefe de local al aprobarla: hoy + el máximo de días
 * hábiles de la ruta. Con varios vehículos manda el más lejano (la ruta con
 * más días). Funciones puras.
 */

export type PuntoTraslado =
  | 'TORQUEMADA'
  | 'LONQUEN'
  | 'SAN_ANTONIO'
  | 'V_REGION'
  | 'SANTIAGO'
  | 'TALCA'
  | 'LINARES'
  | 'ANTOFAGASTA';

export const NOMBRE_PUNTO: Record<PuntoTraslado, string> = {
  TORQUEMADA: 'Torquemada',
  LONQUEN: 'Lonquén',
  SAN_ANTONIO: 'San Antonio',
  V_REGION: 'V Región',
  SANTIAGO: 'Santiago',
  TALCA: 'Talca',
  LINARES: 'Linares',
  ANTOFAGASTA: 'Antofagasta',
};

/**
 * Punto de cada sucursal, por su id (`sucursal.id`; el código visible va en
 * el comentario). Una sucursal nueva se agrega aquí; sin punto, no tiene plazo.
 */
const PUNTO_POR_SUCURSAL: Record<number, PuntoTraslado> = {
  120: 'TORQUEMADA', // 120A Torquemada venta
  410: 'TORQUEMADA', // 120B Torquemada acopio
  119: 'LONQUEN', // 119A Lonquén venta
  409: 'LONQUEN', // 119B Lonquén acopio
  111: 'SAN_ANTONIO',
  101: 'V_REGION',
  102: 'V_REGION',
  104: 'V_REGION',
  105: 'V_REGION',
  106: 'V_REGION',
  115: 'V_REGION',
  117: 'V_REGION',
  118: 'V_REGION',
  124: 'V_REGION',
  135: 'V_REGION',
  136: 'V_REGION',
  112: 'SANTIAGO',
  113: 'SANTIAGO',
  121: 'SANTIAGO',
  122: 'SANTIAGO',
  129: 'SANTIAGO',
  130: 'SANTIAGO',
  133: 'SANTIAGO',
  137: 'SANTIAGO',
  140: 'SANTIAGO',
  143: 'SANTIAGO',
  144: 'SANTIAGO',
  145: 'SANTIAGO',
  126: 'TALCA',
  142: 'TALCA',
  139: 'LINARES',
  109: 'ANTOFAGASTA',
  123: 'ANTOFAGASTA',
};

export interface PlazoRuta {
  minDias: number;
  maxDias: number;
  nota?: string;
}

const CONSOLIDACION = 'consolidación de carga';

/** Rutas con plazo, en días hábiles ("24 a 48 hrs" = 1 a 2 días). Van en un solo sentido. */
const PLAZOS: Partial<Record<`${PuntoTraslado}>${PuntoTraslado}`, PlazoRuta>> = {
  'TORQUEMADA>V_REGION': { minDias: 1, maxDias: 2 },
  'TORQUEMADA>LONQUEN': { minDias: 5, maxDias: 7 },
  'TORQUEMADA>SAN_ANTONIO': { minDias: 5, maxDias: 7 },
  'LONQUEN>SANTIAGO': { minDias: 1, maxDias: 2 },
  'LONQUEN>TORQUEMADA': { minDias: 5, maxDias: 7 },
  'LONQUEN>SAN_ANTONIO': { minDias: 5, maxDias: 7 },
  'SAN_ANTONIO>LONQUEN': { minDias: 5, maxDias: 7 },
  'SAN_ANTONIO>TORQUEMADA': { minDias: 5, maxDias: 7 },
  'TORQUEMADA>TALCA': { minDias: 5, maxDias: 7, nota: CONSOLIDACION },
  'TORQUEMADA>LINARES': { minDias: 5, maxDias: 7, nota: CONSOLIDACION },
  'SANTIAGO>TALCA': { minDias: 5, maxDias: 7, nota: CONSOLIDACION },
  'SANTIAGO>LINARES': { minDias: 5, maxDias: 7, nota: CONSOLIDACION },
  'SANTIAGO>ANTOFAGASTA': { minDias: 10, maxDias: 10 },
  'ANTOFAGASTA>SANTIAGO': { minDias: 10, maxDias: 10 },
  // Confirmado el 2026-12-15 (poco frecuente).
  'TALCA>ANTOFAGASTA': { minDias: 10, maxDias: 10 },
  'ANTOFAGASTA>TALCA': { minDias: 10, maxDias: 10 },
};

export function puntoDeSucursal(sucursalId: number | null | undefined): PuntoTraslado | null {
  if (sucursalId == null) return null;
  return PUNTO_POR_SUCURSAL[sucursalId] ?? null;
}

/** Plazo de la ruta entre dos sucursales; null si es la misma sucursal o la ruta no tiene plazo definido. */
export function plazoEntreSucursales(origenId: number | null | undefined, destinoId: number | null | undefined): PlazoRuta | null {
  if (origenId == null || destinoId == null || origenId === destinoId) return null;
  const origen = puntoDeSucursal(origenId);
  const destino = puntoDeSucursal(destinoId);
  if (!origen || !destino) return null;
  return PLAZOS[`${origen}>${destino}`] ?? null;
}

/** "Torquemada → Talca: 5 a 7 días hábiles (consolidación de carga)". */
export function textoPlazo(origenId: number, destinoId: number, plazo: PlazoRuta): string {
  const ruta = `${NOMBRE_PUNTO[puntoDeSucursal(origenId)!]} → ${NOMBRE_PUNTO[puntoDeSucursal(destinoId)!]}`;
  const dias = plazo.minDias === plazo.maxDias ? `${plazo.maxDias}` : `${plazo.minDias} a ${plazo.maxDias}`;
  return `${ruta}: ${dias} días hábiles${plazo.nota ? ` (${plazo.nota})` : ''}`;
}

/** Suma días hábiles (lunes a viernes; no considera feriados) a una fecha "YYYY-MM-DD". */
export function sumarDiasHabiles(fecha: string, dias: number): string {
  const d = new Date(`${fecha.slice(0, 10)}T00:00:00Z`);
  let restantes = dias;
  while (restantes > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const dia = d.getUTCDay();
    if (dia !== 0 && dia !== 6) restantes--;
  }
  return d.toISOString().slice(0, 10);
}

export interface FechaMinimaEntrega {
  /** "YYYY-MM-DD": hoy + el máximo de días hábiles de la ruta más larga. */
  fecha: string;
  /** Ruta que manda (la del vehículo más lejano), para explicarla. */
  detalle: string;
}

/**
 * Fecha mínima de entrega de una solicitud: entre las sucursales de origen de
 * sus vehículos, la ruta hacia el destino con más días hábiles. Null si
 * ninguna ruta tiene plazo (misma sucursal o ruta sin definir): entonces el
 * mínimo es hoy.
 */
export function fechaMinimaEntrega(
  origenes: Array<number | null | undefined>,
  destinoId: number | null | undefined,
  hoy: string
): FechaMinimaEntrega | null {
  let peor: { origen: number; plazo: PlazoRuta } | null = null;
  for (const origen of new Set(origenes)) {
    const plazo = plazoEntreSucursales(origen, destinoId);
    if (plazo && origen != null && (!peor || plazo.maxDias > peor.plazo.maxDias)) peor = { origen, plazo };
  }
  if (!peor || destinoId == null) return null;
  return { fecha: sumarDiasHabiles(hoy, peor.plazo.maxDias), detalle: textoPlazo(peor.origen, destinoId, peor.plazo) };
}

/** Error si la fecha propuesta es anterior a la mínima por traslado; null si cumple. */
export function errorFechaMinimaEntrega(fecha: string, minima: FechaMinimaEntrega | null): string | null {
  if (!minima || fecha.slice(0, 10) >= minima.fecha) return null;
  return `La fecha límite de entrega no puede ser anterior al ${formatFecha(minima.fecha)}, por el tiempo de traslado del vehículo más lejano (${minima.detalle}).`;
}
