/**
 * Detalle por fila de "Importar Stock" (2026-12-18): qué pasó con cada fila del
 * archivo. Lo arma `VehiculoService.importVehiculosCSV` y se muestra en el
 * modal de resultado (tabla con scroll) y en el Excel "Descargar detalle".
 */

export type CategoriaImportacion = 'importado' | 'duplicado' | 'error' | 'no_importado';

export interface FilaDetalleImportacion {
  /** Número de fila en el archivo (la 1 son los títulos). */
  fila: number;
  chasis: string;
  marca: string;
  modelo: string;
  /** Ubicación tal como venía en el archivo. */
  ubicacion: string;
  categoria: CategoriaImportacion;
  /** Vacío en los importados. */
  motivo: string;
}

/** Orden de las pestañas. */
export const CATEGORIAS_IMPORTACION: CategoriaImportacion[] = ['importado', 'duplicado', 'error', 'no_importado'];

export const ETIQUETA_CATEGORIA_IMPORTACION: Record<CategoriaImportacion, string> = {
  importado: 'Importados',
  duplicado: 'Duplicados',
  error: 'Con error',
  no_importado: 'No importados',
};

export const MOTIVO_SIN_CHASIS = 'Fila sin chasis.';
export const MOTIVO_DUPLICADO_INVENTARIO = 'Ya estaba en el inventario.';

export function motivoChasisNoValido(chasis: string): string {
  return `Chasis no válido (${chasis.length} caracteres; debe tener 17).`;
}

export function motivoDuplicadoEnArchivo(filaOriginal: number): string {
  return `Repetido en el archivo (ya viene en la fila ${filaOriginal}).`;
}

/** Cantidad de filas por categoría (todas las categorías, aunque sea 0). */
export function contarPorCategoria(detalle: FilaDetalleImportacion[]): Record<CategoriaImportacion, number> {
  const conteo: Record<CategoriaImportacion, number> = { importado: 0, duplicado: 0, error: 0, no_importado: 0 };
  for (const f of detalle) conteo[f.categoria]++;
  return conteo;
}

/** Filas de una categoría, en el orden del archivo. */
export function filasDeCategoria(detalle: FilaDetalleImportacion[], categoria: CategoriaImportacion): FilaDetalleImportacion[] {
  return detalle.filter((f) => f.categoria === categoria).sort((a, b) => a.fila - b.fila);
}

/** Filas del Excel "Descargar detalle": todas, en el orden del archivo, con su resultado. */
export function filasExcelDetalleImportacion(detalle: FilaDetalleImportacion[]): Array<Record<string, string | number>> {
  return [...detalle]
    .sort((a, b) => a.fila - b.fila)
    .map((f) => ({
      Fila: f.fila,
      'VIN/Chasis': f.chasis,
      Marca: f.marca,
      Modelo: f.modelo,
      'Ubicación': f.ubicacion,
      Resultado: ETIQUETA_CATEGORIA_IMPORTACION[f.categoria],
      Motivo: f.motivo,
    }));
}

/** Encabezados del Excel del detalle (para cuando no hay filas). */
export const ENCABEZADOS_DETALLE_IMPORTACION = ['Fila', 'VIN/Chasis', 'Marca', 'Modelo', 'Ubicación', 'Resultado', 'Motivo'];
