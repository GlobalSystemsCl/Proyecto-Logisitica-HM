import { formatFecha } from '@/lib/fechas';

/**
 * Tiempos de traslado por zona (definidos por el cliente el 2026-12-15). Fijan
 * la fecha mínima de entrega que pueden proponer el ejecutivo al crear una
 * solicitud y el jefe de local al aprobarla: hoy + los días hábiles entre la
 * zona de origen del vehículo y la del destino. Con varios vehículos manda el
 * más lejano. Cada sucursal toma los tiempos de su zona (`sucursal.zona_id`):
 * una sucursal nueva en una zona queda con sus tiempos. Funciones puras.
 */

/** Ids de `public.zona`. */
export const ZONA = { NORTE: 1, CENTRO: 2, SANTIAGO: 3, SUR: 4 } as const;

const NOMBRE_ZONA: Record<number, string> = {
  [ZONA.NORTE]: 'Norte',
  [ZONA.CENTRO]: 'Centro',
  [ZONA.SANTIAGO]: 'Santiago',
  [ZONA.SUR]: 'Sur',
};

/** Entre sucursales distintas de una misma zona. */
export const DIAS_MISMA_ZONA = 2;

/** Días hábiles entre zonas distintas; valen en los dos sentidos. */
const DIAS_ENTRE_ZONAS: Array<[number, number, number]> = [
  [ZONA.NORTE, ZONA.CENTRO, 10],
  [ZONA.NORTE, ZONA.SANTIAGO, 10],
  [ZONA.NORTE, ZONA.SUR, 10],
  [ZONA.CENTRO, ZONA.SANTIAGO, 5],
  [ZONA.CENTRO, ZONA.SUR, 7],
  [ZONA.SANTIAGO, ZONA.SUR, 5],
];

/** Zona de cada sucursal: `{ [sucursal.id]: sucursal.zona_id }`. */
export type ZonasPorSucursal = Record<number, number | null | undefined>;

/** Arma el mapa sucursal → zona desde una lista de sucursales. */
export function zonasPorSucursal(sucursales: Array<{ id: number; zona_id?: number | null }>): ZonasPorSucursal {
  return Object.fromEntries(sucursales.map((s) => [s.id, s.zona_id ?? null]));
}

export function nombreZona(zonaId: number): string {
  return NOMBRE_ZONA[zonaId] ?? `Zona ${zonaId}`;
}

/** Días hábiles entre dos zonas; null si alguna falta o el par no tiene tiempo definido. */
export function diasEntreZonas(origen: number | null | undefined, destino: number | null | undefined): number | null {
  if (origen == null || destino == null) return null;
  if (origen === destino) return DIAS_MISMA_ZONA;
  const par = DIAS_ENTRE_ZONAS.find(([a, b]) => (a === origen && b === destino) || (a === destino && b === origen));
  return par ? par[2] : null;
}

/** "Norte → Centro: 10 días hábiles" o "dentro de la zona Centro: 2 días hábiles". */
export function textoPlazo(zonaOrigen: number, zonaDestino: number, dias: number): string {
  const ruta =
    zonaOrigen === zonaDestino
      ? `dentro de la zona ${nombreZona(zonaOrigen)}`
      : `${nombreZona(zonaOrigen)} → ${nombreZona(zonaDestino)}`;
  return `${ruta}: ${dias} días hábiles`;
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
  /** "YYYY-MM-DD": hoy + los días hábiles de la ruta más larga. */
  fecha: string;
  /** Ruta que manda (la del vehículo más lejano), para explicarla. */
  detalle: string;
}

/**
 * Fecha mínima de entrega de una solicitud: entre las sucursales de origen de
 * sus vehículos, la de más días hábiles hasta el destino. Un vehículo que ya
 * está en el destino no suma. Null si ninguno tiene tiempo (entonces el mínimo es hoy).
 */
export function fechaMinimaEntrega(
  origenes: Array<number | null | undefined>,
  destinoId: number | null | undefined,
  zonas: ZonasPorSucursal,
  hoy: string
): FechaMinimaEntrega | null {
  if (destinoId == null) return null;
  const zonaDestino = zonas[destinoId];
  if (zonaDestino == null) return null;
  let peor: { zona: number; dias: number } | null = null;
  for (const origen of new Set(origenes)) {
    if (origen == null || origen === destinoId) continue;
    const zona = zonas[origen];
    const dias = diasEntreZonas(zona, zonaDestino);
    if (zona != null && dias != null && (!peor || dias > peor.dias)) peor = { zona, dias };
  }
  if (!peor) return null;
  return { fecha: sumarDiasHabiles(hoy, peor.dias), detalle: textoPlazo(peor.zona, zonaDestino, peor.dias) };
}

/** Error si la fecha propuesta es anterior a la mínima por traslado; null si cumple. */
export function errorFechaMinimaEntrega(fecha: string, minima: FechaMinimaEntrega | null): string | null {
  if (!minima || fecha.slice(0, 10) >= minima.fecha) return null;
  return `La fecha límite de entrega no puede ser anterior al ${formatFecha(minima.fecha)}, por el tiempo de traslado del vehículo más lejano (${minima.detalle}).`;
}
