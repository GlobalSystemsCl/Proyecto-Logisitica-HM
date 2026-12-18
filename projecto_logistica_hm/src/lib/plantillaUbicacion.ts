import type { DataValidation, Workbook } from 'exceljs';
import { codigoVisibleSucursal } from '@/lib/busqueda';
import { crearLibroExcel } from '@/lib/excel';
import { esChasisValido, normalizarEncabezado } from '@/lib/importStock';
import { esSucursalActiva } from '@/lib/sucursalActiva';
import { esSeleccionableParaMover } from '@/lib/ubicacionMasiva';

/**
 * Cambio de ubicación masivo con Excel (2026-11-23). Se descarga una
 * plantilla con los vehículos sin ubicación (VIN, ID Sucursal, Marca y Modelo,
 * en ese orden, desde el 2026-12-04), se completa la columna ID Sucursal y se
 * vuelve a subir: solo se actualizan los vehículos de las filas con sucursal,
 * buscados por su VIN. Marca y Modelo son de referencia: al subir se ignoran.
 */

export const COLUMNA_VIN = 'VIN';
export const COLUMNA_UBICACION = 'ID Sucursal';
export const COLUMNA_MARCA = 'Marca';
export const COLUMNA_MODELO = 'Modelo';
export const HOJA_PLANTILLA = 'Ubicaciones';
export const HOJA_SUCURSALES = 'Sucursales';
// Sin tope de filas (2026-12-18): el listado completo de "Exportar" se vuelve a
// subir entero, sea cual sea el tamaño del inventario.

const ALIAS_VIN = ['vin', 'chasis', 'n° chasis', 'nro chasis'];
const ALIAS_UBICACION = ['id sucursal', 'id de sucursal', 'id sucursales', 'id', 'ubicacion', 'sucursal'];

export interface SucursalPlantilla {
  id: number;
  codigo?: string | null;
  nombre: string | null;
  activa?: boolean | null;
}

export interface FilaPlantillaUbicacion {
  /** Número de fila en el Excel (la 1 son los títulos). */
  fila: number;
  vin: string;
  ubicacion: string;
}

export interface ErrorFilaUbicacion {
  fila: number;
  vin: string;
  motivo: string;
}

export interface AnalisisPlantillaUbicacion {
  /** Vehículos a mover, agrupados por sucursal de destino. */
  grupos: Array<{ sucursalId: number; vins: string[] }>;
  /** Filas con la ubicación vacía: no se tocan. */
  sinUbicacion: number;
  errores: ErrorFilaUbicacion[];
}

/** Vehículos que van en la plantilla: sin ubicación y libres (no reservados ni en camino), por VIN. */
export function vehiculosParaPlantillaUbicacion<
  T extends { chasis: string; ubicacion: number | null; estado_disponibilidad: string; en_transito_hacia?: string | null },
>(vehiculos: T[]): T[] {
  return vehiculos
    .filter((v) => v.ubicacion == null && esSeleccionableParaMover(v))
    .sort((a, b) => a.chasis.localeCompare(b.chasis));
}

/**
 * Filas de la hoja "Sucursales": las activas, con su ID (el código visible:
 * "101", "120B"), que es lo que ofrece la lista desplegable, y su nombre de referencia.
 */
export function opcionesSucursalPlantilla(sucursales: SucursalPlantilla[]): Array<{ id: string; nombre: string }> {
  return sucursales.filter(esSucursalActiva).map((s) => ({ id: codigoVisibleSucursal(s), nombre: (s.nombre ?? '').trim() }));
}

/**
 * Código de sucursal al inicio de la celda: "120B" → "120B", "120B · TORQUEMADA…"
 * (plantillas anteriores) → "120B",
 * "101" → "101". `null` si no empieza con un código.
 */
export function codigoDesdeUbicacion(texto: string): string | null {
  const m = /^\s*(\d+[A-Za-z]?)(?=$|[\s·\-–,.])/.exec(texto ?? '');
  return m ? m[1].toUpperCase() : null;
}

/** Sucursal de un código: primero el código visible exacto ("119B"); si es solo número, el id. */
export function sucursalPorCodigo<T extends SucursalPlantilla>(sucursales: T[], codigo: string): T | null {
  const c = codigo.toUpperCase();
  const exacta = sucursales.find((s) => codigoVisibleSucursal(s).toUpperCase() === c);
  if (exacta) return exacta;
  if (/^\d+$/.test(c)) return sucursales.find((s) => s.id === Number(c)) ?? null;
  return null;
}

/**
 * Lee la hoja (filas como las entrega SheetJS con `header: 1`): busca las
 * columnas VIN e ID Sucursal (o Ubicación, la plantilla anterior) en la primera fila.
 */
export function leerPlantillaUbicacion(
  matriz: unknown[][],
): { filas: FilaPlantillaUbicacion[]; error?: undefined } | { filas?: undefined; error: string } {
  const encabezados = (matriz[0] ?? []).map((c) => normalizarEncabezado(String(c ?? '')));
  const iVin = encabezados.findIndex((h) => ALIAS_VIN.includes(h));
  const iUbicacion = encabezados.findIndex((h) => ALIAS_UBICACION.includes(h));
  if (iVin < 0 || iUbicacion < 0) {
    return { error: 'El archivo debe tener las columnas VIN e ID Sucursal. Usa la plantilla descargada.' };
  }
  const filas: FilaPlantillaUbicacion[] = [];
  matriz.slice(1).forEach((fila, i) => {
    const vin = String(fila?.[iVin] ?? '').trim().toUpperCase();
    const ubicacion = String(fila?.[iUbicacion] ?? '').trim();
    if (!vin && !ubicacion) return;
    filas.push({ fila: i + 2, vin, ubicacion });
  });
  if (filas.length === 0) return { error: 'El archivo no tiene vehículos.' };
  return { filas };
}

/**
 * Valida cada fila y agrupa los VIN por sucursal de destino. Las filas sin
 * ubicación se cuentan y no se tocan. Error por fila: VIN no válido o
 * repetido, ubicación desconocida o sucursal desactivada.
 */
export function analizarPlantillaUbicacion(
  filas: FilaPlantillaUbicacion[],
  sucursales: SucursalPlantilla[],
): AnalisisPlantillaUbicacion {
  const porSucursal = new Map<number, string[]>();
  const vistos = new Set<string>();
  const errores: ErrorFilaUbicacion[] = [];
  let sinUbicacion = 0;

  for (const f of filas) {
    if (!f.ubicacion) {
      sinUbicacion++;
      continue;
    }
    if (!esChasisValido(f.vin)) {
      errores.push({ fila: f.fila, vin: f.vin, motivo: 'VIN no válido (debe tener 17 caracteres).' });
      continue;
    }
    if (vistos.has(f.vin)) {
      errores.push({ fila: f.fila, vin: f.vin, motivo: 'VIN repetido en el archivo.' });
      continue;
    }
    vistos.add(f.vin);
    const codigo = codigoDesdeUbicacion(f.ubicacion);
    const sucursal = codigo ? sucursalPorCodigo(sucursales, codigo) : null;
    if (!sucursal) {
      errores.push({ fila: f.fila, vin: f.vin, motivo: `Ubicación desconocida: "${f.ubicacion}". Elígela de la lista.` });
      continue;
    }
    if (!esSucursalActiva(sucursal)) {
      errores.push({ fila: f.fila, vin: f.vin, motivo: `La sucursal ${codigoVisibleSucursal(sucursal)} está desactivada.` });
      continue;
    }
    const vins = porSucursal.get(sucursal.id) ?? [];
    vins.push(f.vin);
    porSucursal.set(sucursal.id, vins);
  }

  return {
    grupos: [...porSucursal.entries()].map(([sucursalId, vins]) => ({ sucursalId, vins })),
    sinUbicacion,
    errores,
  };
}

/**
 * Listado completo de "Exportar" (2026-12-18): separa las filas cuya ID Sucursal
 * es la sucursal donde el vehículo ya está. No se tocan ni se informan como
 * error (aunque el vehículo esté reservado o en traslado); solo se cuentan. La
 * plantilla de ubicaciones trae únicamente vehículos sin ubicación, así que con
 * ella esto nunca separa nada.
 */
export function separarFilasSinCambio(
  filas: FilaPlantillaUbicacion[],
  ubicacionActual: ReadonlyMap<string, number | null>,
  sucursales: SucursalPlantilla[],
): { filas: FilaPlantillaUbicacion[]; sinCambios: number } {
  const resto: FilaPlantillaUbicacion[] = [];
  let sinCambios = 0;
  for (const f of filas) {
    const actual = f.ubicacion ? ubicacionActual.get(f.vin) : undefined;
    if (actual != null) {
      const codigo = codigoDesdeUbicacion(f.ubicacion);
      const sucursal = codigo ? sucursalPorCodigo(sucursales, codigo) : null;
      if (sucursal && sucursal.id === actual) {
        sinCambios++;
        continue;
      }
    }
    resto.push(f);
  }
  return { filas: resto, sinCambios };
}

/**
 * Resumen de la carga para mostrar al usuario. "Sin cambios" solo aparece
 * cuando hay (listado completo): con la plantilla el texto es el de siempre.
 */
export function resumenCargaUbicaciones(r: { movidos: number; noActualizados: number; sinUbicacion: number; sinCambios?: number }): string {
  const partes = [`${r.movidos} vehículo(s) cambiaron de ubicación.`];
  if (r.noActualizados > 0) partes.push(`${r.noActualizados} no se actualizaron (ver detalle).`);
  if (r.sinUbicacion > 0) partes.push(`${r.sinUbicacion} fila(s) sin ubicación quedaron igual.`);
  if (r.sinCambios && r.sinCambios > 0) partes.push(`${r.sinCambios} sin cambios (ya estaban en esa sucursal).`);
  return partes.join(' ');
}

/**
 * Plantilla: hoja "Ubicaciones" (VIN, ID Sucursal con lista desplegable de
 * sucursales activas, solo el ID, Marca y Modelo) y hoja "Sucursales" con
 * el ID y el nombre de cada opción. Sin encabezado
 * de exportación: se vuelve a subir tal cual.
 */
export async function crearPlantillaUbicaciones(
  vehiculos: Array<{ chasis: string; marca?: string | null; modelo?: string | null }>,
  sucursales: SucursalPlantilla[],
): Promise<Workbook> {
  const opciones = opcionesSucursalPlantilla(sucursales);
  const libro = await crearLibroExcel(
    [
      {
        nombre: HOJA_PLANTILLA,
        filas: vehiculos.map((v) => ({
          [COLUMNA_VIN]: v.chasis,
          [COLUMNA_UBICACION]: '',
          [COLUMNA_MARCA]: v.marca ?? '',
          [COLUMNA_MODELO]: v.modelo ?? '',
        })),
        encabezados: [COLUMNA_VIN, COLUMNA_UBICACION, COLUMNA_MARCA, COLUMNA_MODELO],
      },
      {
        nombre: HOJA_SUCURSALES,
        filas: opciones.map((o) => ({ [COLUMNA_UBICACION]: o.id, Nombre: o.nombre })),
        encabezados: [COLUMNA_UBICACION, 'Nombre'],
      },
    ],
    null,
  );
  const hoja = libro.getWorksheet(HOJA_PLANTILLA)!;
  hoja.getColumn(2).width = 14;
  if (opciones.length > 0 && vehiculos.length > 0) {
    // Una sola regla para toda la columna. Celda por celda, ExcelJS ordena las
    // direcciones como texto ("B10" antes que "B2") y escribe rangos que se
    // pisan (B2:B798 y B10:B798), que Excel puede marcar como contenido dañado.
    (hoja as unknown as HojaConValidaciones).dataValidations.add(rangoListaUbicacion(vehiculos.length), {
      type: 'list',
      allowBlank: true,
      formulae: [`${HOJA_SUCURSALES}!$A$2:$A$${opciones.length + 1}`],
      showErrorMessage: true,
      errorTitle: 'Ubicación',
      error: 'Elige una sucursal de la lista.',
    });
  }
  return libro;
}

/** Vehículo del listado completo: su ubicación actual llena la columna ID Sucursal. */
export interface VehiculoExportacion {
  chasis: string;
  marca?: string | null;
  modelo?: string | null;
  ubicacion: number | null;
}

/**
 * Filas del listado completo, en el formato de la plantilla de ubicaciones:
 * todos los vehículos ordenados por VIN, con ID Sucursal = código visible de la
 * sucursal donde están (vacío si no tienen ubicación).
 */
export function filasExportacionInventario(
  vehiculos: VehiculoExportacion[],
  sucursales: SucursalPlantilla[],
): Array<Record<string, string>> {
  const porId = new Map(sucursales.map((s) => [s.id, s]));
  return [...vehiculos]
    .sort((a, b) => a.chasis.localeCompare(b.chasis))
    .map((v) => {
      const sucursal = v.ubicacion != null ? porId.get(v.ubicacion) : undefined;
      return {
        [COLUMNA_VIN]: v.chasis,
        [COLUMNA_UBICACION]: sucursal ? codigoVisibleSucursal(sucursal) : v.ubicacion != null ? String(v.ubicacion) : '',
        [COLUMNA_MARCA]: v.marca ?? '',
        [COLUMNA_MODELO]: v.modelo ?? '',
      };
    });
}

/**
 * Botón "Exportar" (2026-12-18): el inventario completo, tengan o no ubicación,
 * en el mismo formato que la plantilla (hojas Ubicaciones y Sucursales, lista
 * desplegable en ID Sucursal) para que se pueda volver a subir en "Ubicación
 * por Excel". No cambia la plantilla: es otra función.
 */
export async function crearExportacionInventario(vehiculos: VehiculoExportacion[], sucursales: SucursalPlantilla[]): Promise<Workbook> {
  const opciones = opcionesSucursalPlantilla(sucursales);
  const filas = filasExportacionInventario(vehiculos, sucursales);
  const libro = await crearLibroExcel(
    [
      { nombre: HOJA_PLANTILLA, filas, encabezados: [COLUMNA_VIN, COLUMNA_UBICACION, COLUMNA_MARCA, COLUMNA_MODELO] },
      {
        nombre: HOJA_SUCURSALES,
        filas: opciones.map((o) => ({ [COLUMNA_UBICACION]: o.id, Nombre: o.nombre })),
        encabezados: [COLUMNA_UBICACION, 'Nombre'],
      },
    ],
    null,
  );
  const hoja = libro.getWorksheet(HOJA_PLANTILLA)!;
  hoja.getColumn(2).width = 14;
  if (opciones.length > 0 && filas.length > 0) {
    (hoja as unknown as HojaConValidaciones).dataValidations.add(rangoListaUbicacion(filas.length), {
      type: 'list',
      allowBlank: true,
      formulae: [`${HOJA_SUCURSALES}!$A$2:$A$${opciones.length + 1}`],
      showErrorMessage: true,
      errorTitle: 'Ubicación',
      error: 'Elige una sucursal de la lista.',
    });
  }
  return libro;
}

/** `dataValidations` existe en ExcelJS 4.4, pero no está en sus tipos. */
interface HojaConValidaciones {
  dataValidations: { add(rango: string, validacion: DataValidation): void; model: Record<string, DataValidation> };
}

/** Celdas de la columna ID Sucursal con lista desplegable: "B2:B<última fila>". */
export function rangoListaUbicacion(totalVehiculos: number): string {
  return `B2:B${totalVehiculos + 1}`;
}
