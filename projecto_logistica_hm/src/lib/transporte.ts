import { formatearPatente, normalizarPatente, validarPatente } from '@/lib/patente';
import { formatearRut } from '@/lib/rut';
import { plano } from '@/lib/busqueda';
import type { AsignacionTransporte, Camion, EmpresaTransporte, TransportistaResumen } from '@/types/transportista.types';

/**
 * Búsqueda de empresas de transporte (R10): por nombre de la empresa, RUT
 * (con o sin puntos ni guion), patente (con o sin guion) o transportista.
 * Funciones puras.
 */
export function coincideEmpresa(empresa: EmpresaTransporte, busqueda: string): boolean {
  const texto = busqueda.trim().toLowerCase();
  if (!texto) return true;
  const soloRut = texto.replace(/[^0-9k]/g, '');
  const soloPatente = normalizarPatente(texto);
  if (empresa.nombre.toLowerCase().includes(texto)) return true;
  if (soloRut.length >= 3 && empresa.rut.toLowerCase().replace(/[^0-9k]/g, '').includes(soloRut)) return true;
  return empresa.camiones.some(
    (c) =>
      (soloPatente.length >= 2 && c.patente.includes(soloPatente)) ||
      (c.conductor_nombre ?? '').toLowerCase().includes(texto)
  );
}

/** Máximo de empresas sugeridas al buscar en el selector. */
export const MAX_SUGERENCIAS_EMPRESA = 8;

/** Empresas que coinciden con la búsqueda; con `soloActivas`, oculta las inactivas. */
export function filtrarEmpresas(empresas: EmpresaTransporte[], busqueda: string, soloActivas = false): EmpresaTransporte[] {
  return empresas.filter((e) => (!soloActivas || e.activo) && coincideEmpresa(e, busqueda));
}

/** Empresas activas con sus camiones activos: lo que se ofrece al despachar. */
export function empresasParaProgramar(empresas: EmpresaTransporte[]): EmpresaTransporte[] {
  return empresas.filter((e) => e.activo).map((e) => ({ ...e, camiones: e.camiones.filter((c) => c.activo) }));
}

/** Camión (y su empresa) por patente, con o sin guion; null si no está. */
export function buscarCamion(
  empresas: EmpresaTransporte[],
  patente: string
): { empresa: EmpresaTransporte; camion: Camion } | null {
  const p = normalizarPatente(patente);
  if (!p) return null;
  for (const empresa of empresas) {
    const camion = empresa.camiones.find((c) => c.patente === p);
    if (camion) return { empresa, camion };
  }
  return null;
}

/**
 * Texto del transporte de un traslado: "ABCD-12 · Pedro Soto · Transportes Sur
 * (76.543.210-3)". Lo programado antes del 2026-11-11 solo tiene la empresa.
 */
export function textoTransporte(d: {
  transportista: TransportistaResumen | null;
  patente_camion?: string | null;
  conductor_nombre?: string | null;
}): string {
  const empresa = d.transportista ? `${d.transportista.nombre} (${formatearRut(d.transportista.rut)})` : '';
  return [d.patente_camion ? formatearPatente(d.patente_camion) : '', d.conductor_nombre ?? '', empresa]
    .filter(Boolean)
    .join(' · ');
}

/** Para los filtros "RUT o patente": coincide con la patente o el RUT de la empresa. */
export function coincideTransporte(
  d: { transportista: TransportistaResumen | null; patente_camion?: string | null },
  busqueda: string
): boolean {
  const texto = busqueda.trim();
  if (!texto) return true;
  const patente = normalizarPatente(texto);
  const rut = texto.toLowerCase().replace(/[^0-9k]/g, '');
  if (patente.length >= 2 && (d.patente_camion ?? '').includes(patente)) return true;
  return rut.length >= 3 && (d.transportista?.rut ?? '').toLowerCase().replace(/[^0-9k]/g, '').includes(rut);
}

/**
 * Error del formulario de transporte antes de enviarlo, o null si sirve: la
 * empresa es obligatoria; la patente es opcional, pero si se escribe debe ser
 * de un camión registrado (activo) de esa empresa; el conductor es opcional.
 */
export function errorAsignacionTransporte(empresas: EmpresaTransporte[], valor: AsignacionTransporte | null): string | null {
  const empresa = empresas.find((e) => e.id === valor?.transportistaId);
  if (!valor || !empresa) return 'Elige la empresa de transporte.';
  if (!valor.patente?.trim()) return null;
  const errorPatente = validarPatente(valor.patente);
  if (errorPatente) return errorPatente;
  if (!buscarCamion([empresa], valor.patente)) {
    return `La patente no está registrada en ${empresa.nombre}: regístrala o deja el campo vacío.`;
  }
  return null;
}

/**
 * Conductor que queda al elegir o cambiar el camión: se propone el habitual
 * del camión nuevo, sin pisar uno que el usuario haya elegido a mano.
 */
export function conductorAlCambiarCamion(
  empresa: EmpresaTransporte,
  actual: { patente: string | null; conductorNombre: string | null },
  patenteNueva: string
): string | null {
  const habitual = (patente: string | null) => buscarCamion([empresa], patente ?? '')?.camion.conductor_nombre || null;
  const elegido = actual.conductorNombre?.trim() && actual.conductorNombre !== habitual(actual.patente) ? actual.conductorNombre : null;
  return elegido ?? habitual(patenteNueva);
}

/**
 * Empresas por RUT (con o sin puntos ni guion) o nombre, para el primer paso
 * del selector de transporte. Sin texto, ninguna.
 */
export function buscarEmpresasPorRut(empresas: EmpresaTransporte[], busqueda: string, max = MAX_SUGERENCIAS_EMPRESA): EmpresaTransporte[] {
  const texto = plano(busqueda);
  if (!texto) return [];
  const soloRut = texto.replace(/[^0-9k]/g, '');
  return empresas
    .filter(
      (e) =>
        (soloRut.length >= 3 && e.rut.toLowerCase().replace(/[^0-9k]/g, '').includes(soloRut)) ||
        plano(e.nombre).includes(texto)
    )
    .slice(0, max);
}

/** Camiones de una empresa cuya patente contiene lo escrito (con o sin guion). Sin texto, todos. */
export function camionesDeEmpresa(empresa: EmpresaTransporte, busqueda: string): Camion[] {
  const p = normalizarPatente(busqueda);
  return empresa.camiones.filter((c) => !p || c.patente.includes(p));
}

/** Conductores posibles de una empresa: los habituales de sus camiones, sin repetir y en orden alfabético. */
export function conductoresDeEmpresa(empresa: EmpresaTransporte): string[] {
  const nombres = new Map<string, string>();
  for (const c of empresa.camiones) {
    const n = (c.conductor_nombre ?? '').trim().replace(/\s+/g, ' ');
    if (n && !nombres.has(plano(n))) nombres.set(plano(n), n);
  }
  return [...nombres.values()].sort((a, b) => a.localeCompare(b, 'es'));
}
