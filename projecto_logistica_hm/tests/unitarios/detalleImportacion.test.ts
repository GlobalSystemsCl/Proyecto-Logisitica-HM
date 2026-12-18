import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  contarPorCategoria,
  ENCABEZADOS_DETALLE_IMPORTACION,
  filasDeCategoria,
  filasExcelDetalleImportacion,
  motivoChasisNoValido,
  motivoDuplicadoEnArchivo,
  type FilaDetalleImportacion,
} from '@/lib/detalleImportacion';

function fila(f: number, categoria: FilaDetalleImportacion['categoria'], motivo = ''): FilaDetalleImportacion {
  return { fila: f, chasis: `VIN${f}`, marca: 'HYUNDAI', modelo: 'TUCSON', ubicacion: '101', categoria, motivo };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('contarPorCategoria', () => {
  it('should_count_rows_per_category', () => {
    expect(contarPorCategoria([fila(2, 'importado'), fila(3, 'importado'), fila(4, 'duplicado'), fila(5, 'no_importado')])).toEqual({
      importado: 2,
      duplicado: 1,
      error: 0,
      no_importado: 1,
    });
  });

  it('should_return_zero_for_every_category_when_detail_is_empty', () => {
    expect(contarPorCategoria([])).toEqual({ importado: 0, duplicado: 0, error: 0, no_importado: 0 });
  });
});

describe('filasDeCategoria', () => {
  it('should_keep_only_the_category_in_file_order', () => {
    const res = filasDeCategoria([fila(5, 'error'), fila(2, 'importado'), fila(3, 'error')], 'error');
    expect(res.map((f) => f.fila)).toEqual([3, 5]);
  });

  it('should_return_empty_list_when_category_has_no_rows', () => {
    expect(filasDeCategoria([fila(2, 'importado')], 'duplicado')).toEqual([]);
  });
});

describe('filasExcelDetalleImportacion', () => {
  it('should_build_one_row_per_file_row_with_result_label', () => {
    const res = filasExcelDetalleImportacion([fila(3, 'duplicado', 'Ya estaba en el inventario.'), fila(2, 'importado')]);
    expect(res).toEqual([
      { Fila: 2, 'VIN/Chasis': 'VIN2', Marca: 'HYUNDAI', Modelo: 'TUCSON', 'Ubicación': '101', Resultado: 'Importados', Motivo: '' },
      {
        Fila: 3,
        'VIN/Chasis': 'VIN3',
        Marca: 'HYUNDAI',
        Modelo: 'TUCSON',
        'Ubicación': '101',
        Resultado: 'Duplicados',
        Motivo: 'Ya estaba en el inventario.',
      },
    ]);
    expect(Object.keys(res[0])).toEqual(ENCABEZADOS_DETALLE_IMPORTACION);
  });

  it('should_return_empty_list_when_detail_is_empty', () => {
    expect(filasExcelDetalleImportacion([])).toEqual([]);
  });
});

describe('motivos', () => {
  it('should_describe_invalid_chassis_length_and_repeated_row', () => {
    expect(motivoChasisNoValido('CORTO')).toBe('Chasis no válido (5 caracteres; debe tener 17).');
    expect(motivoDuplicadoEnArchivo(4)).toBe('Repetido en el archivo (ya viene en la fila 4).');
  });
});
