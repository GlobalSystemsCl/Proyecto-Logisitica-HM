import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ExcelJS pesa ~1 MB: su primera carga puede pasar los 5 s del timeout con la suite en paralelo.
beforeAll(async () => {
  await import('exceljs');
}, 30_000);
import {
  analizarPlantillaUbicacion,
  codigoDesdeUbicacion,
  crearPlantillaUbicaciones,
  HOJA_PLANTILLA,
  HOJA_SUCURSALES,
  leerPlantillaUbicacion,
  MAX_FILAS_PLANTILLA_UBICACION,
  opcionesSucursalPlantilla,
  rangoListaUbicacion,
  resumenCargaUbicaciones,
  sucursalPorCodigo,
  vehiculosParaPlantillaUbicacion,
} from '@/lib/plantillaUbicacion';

const VIN_A = 'LB3G43S71TX401167';
const VIN_B = 'MA1NZ2NP1T2E76415';

const SUCURSALES = [
  { id: 101, codigo: '101', nombre: '15 NORTE' },
  { id: 119, codigo: '119A', nombre: 'LONQUÉN' },
  { id: 409, codigo: '119B', nombre: 'ACOPIO LONQUÉN' },
  { id: 130, codigo: '130', nombre: 'CERRADA', activa: false },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('vehiculosParaPlantillaUbicacion', () => {
  it('should_keep_only_free_vehicles_without_location_sorted_by_vin', () => {
    const lista = [
      { chasis: 'Z', ubicacion: null, estado_disponibilidad: 'liberado' },
      { chasis: 'A', ubicacion: null, estado_disponibilidad: 'liberado' },
      { chasis: 'B', ubicacion: 101, estado_disponibilidad: 'liberado' },
      { chasis: 'C', ubicacion: null, estado_disponibilidad: 'reservado' },
      { chasis: 'D', ubicacion: null, estado_disponibilidad: 'liberado', en_transito_hacia: '101' },
    ];
    expect(vehiculosParaPlantillaUbicacion(lista).map((v) => v.chasis)).toEqual(['A', 'Z']);
  });
});

describe('opcionesSucursalPlantilla', () => {
  it('should_list_active_branches_with_visible_code_as_id', () => {
    expect(opcionesSucursalPlantilla(SUCURSALES)).toEqual([
      { id: '101', nombre: '15 NORTE' },
      { id: '119A', nombre: 'LONQUÉN' },
      { id: '119B', nombre: 'ACOPIO LONQUÉN' },
    ]);
  });

  it('should_use_branch_id_and_empty_name_when_code_and_name_are_missing', () => {
    expect(opcionesSucursalPlantilla([{ id: 7, nombre: null }])).toEqual([{ id: '7', nombre: '' }]);
  });
});

describe('codigoDesdeUbicacion', () => {
  it('should_take_leading_code_from_dropdown_text_or_plain_code', () => {
    expect(codigoDesdeUbicacion('119b · ACOPIO LONQUÉN')).toBe('119B');
    expect(codigoDesdeUbicacion(' 101 ')).toBe('101');
    expect(codigoDesdeUbicacion('120A - TORQUEMADA')).toBe('120A');
  });

  it('should_return_null_when_text_does_not_start_with_a_code', () => {
    expect(codigoDesdeUbicacion('LONQUÉN')).toBeNull();
    expect(codigoDesdeUbicacion('119BC')).toBeNull();
  });
});

describe('sucursalPorCodigo', () => {
  it('should_prefer_exact_visible_code', () => {
    expect(sucursalPorCodigo(SUCURSALES, '119B')?.id).toBe(409);
  });

  it('should_fall_back_to_id_when_code_is_only_a_number', () => {
    expect(sucursalPorCodigo(SUCURSALES, '119')?.id).toBe(119);
  });

  it('should_return_null_when_code_is_unknown', () => {
    expect(sucursalPorCodigo(SUCURSALES, '999')).toBeNull();
    expect(sucursalPorCodigo(SUCURSALES, '119C')).toBeNull();
  });
});

describe('leerPlantillaUbicacion', () => {
  it('should_read_vin_and_location_columns_skipping_blank_rows', () => {
    const res = leerPlantillaUbicacion([
      ['VIN', 'Ubicación'],
      [VIN_A.toLowerCase(), '101 · 15 NORTE'],
      ['', ''],
      [VIN_B, ''],
    ]);
    expect(res.filas).toEqual([
      { fila: 2, vin: VIN_A, ubicacion: '101 · 15 NORTE' },
      { fila: 4, vin: VIN_B, ubicacion: '' },
    ]);
  });

  it('should_accept_chasis_and_sucursal_as_header_aliases', () => {
    const res = leerPlantillaUbicacion([['Chasis', 'Sucursal'], [VIN_A, '101']]);
    expect(res.filas).toHaveLength(1);
  });

  it('should_fail_when_columns_are_missing', () => {
    expect(leerPlantillaUbicacion([['Marca', 'Modelo'], ['HY', 'X']]).error).toMatch(/VIN e ID Sucursal/);
  });

  it('should_read_new_template_columns_ignoring_brand_and_model', () => {
    const res = leerPlantillaUbicacion([
      ['VIN', 'ID Sucursal', 'Marca', 'Modelo'],
      [VIN_A, '119B · ACOPIO LONQUÉN', 'HYUNDAI', 'TUCSON'],
    ]);
    expect(res.filas).toEqual([{ fila: 2, vin: VIN_A, ubicacion: '119B · ACOPIO LONQUÉN' }]);
  });

  it('should_fail_when_file_has_no_vehicles', () => {
    expect(leerPlantillaUbicacion([['VIN', 'Ubicación']]).error).toMatch(/no tiene vehículos/);
  });

  it('should_fail_when_file_exceeds_row_limit', () => {
    const filas = Array.from({ length: MAX_FILAS_PLANTILLA_UBICACION + 1 }, () => [VIN_A, '101']);
    expect(leerPlantillaUbicacion([['VIN', 'Ubicación'], ...filas]).error).toMatch(/máximo/);
  });
});

describe('analizarPlantillaUbicacion', () => {
  it('should_group_vins_by_branch_and_count_rows_without_location', () => {
    const res = analizarPlantillaUbicacion(
      [
        { fila: 2, vin: VIN_A, ubicacion: '119B · ACOPIO LONQUÉN' },
        { fila: 3, vin: VIN_B, ubicacion: '119B' },
        { fila: 4, vin: 'WBA3A5C50FF123456', ubicacion: '101' },
        { fila: 5, vin: 'XXXXXXXXXXXXXXXXX', ubicacion: '' },
      ],
      SUCURSALES,
    );
    expect(res.grupos).toEqual([
      { sucursalId: 409, vins: [VIN_A, VIN_B] },
      { sucursalId: 101, vins: ['WBA3A5C50FF123456'] },
    ]);
    expect(res.sinUbicacion).toBe(1);
    expect(res.errores).toEqual([]);
  });

  it('should_report_invalid_repeated_unknown_and_deactivated_rows', () => {
    const res = analizarPlantillaUbicacion(
      [
        { fila: 2, vin: 'CORTO', ubicacion: '101' },
        { fila: 3, vin: VIN_A, ubicacion: '101' },
        { fila: 4, vin: VIN_A, ubicacion: '119A' },
        { fila: 5, vin: VIN_B, ubicacion: 'LONQUÉN' },
        { fila: 6, vin: 'WBA3A5C50FF123456', ubicacion: '130 · CERRADA' },
      ],
      SUCURSALES,
    );
    expect(res.grupos).toEqual([{ sucursalId: 101, vins: [VIN_A] }]);
    expect(res.errores.map((e) => [e.fila, e.motivo])).toEqual([
      [2, 'VIN no válido (debe tener 17 caracteres).'],
      [4, 'VIN repetido en el archivo.'],
      [5, 'Ubicación desconocida: "LONQUÉN". Elígela de la lista.'],
      [6, 'La sucursal 130 está desactivada.'],
    ]);
  });
});

describe('resumenCargaUbicaciones', () => {
  it('should_mention_only_the_counts_that_apply', () => {
    expect(resumenCargaUbicaciones({ movidos: 5, noActualizados: 0, sinUbicacion: 0 })).toBe('5 vehículo(s) cambiaron de ubicación.');
    expect(resumenCargaUbicaciones({ movidos: 2, noActualizados: 1, sinUbicacion: 3 })).toBe(
      '2 vehículo(s) cambiaron de ubicación. 1 no se actualizaron (ver detalle). 3 fila(s) sin ubicación quedaron igual.',
    );
  });
});

describe('crearPlantillaUbicaciones', () => {
  it('should_build_vin_branch_brand_model_sheet_with_dropdown_of_active_branches', async () => {
    const libro = await crearPlantillaUbicaciones(
      [{ chasis: VIN_A, marca: 'HYUNDAI', modelo: 'TUCSON' }, { chasis: VIN_B }],
      SUCURSALES
    );

    const hoja = libro.getWorksheet(HOJA_PLANTILLA)!;
    expect(hoja.getRow(1).values).toEqual([undefined, 'VIN', 'ID Sucursal', 'Marca', 'Modelo']);
    expect(hoja.getCell('C2').value).toBe('HYUNDAI');
    expect(hoja.getCell('D2').value).toBe('TUCSON');
    expect(hoja.getCell('A3').value).toBe(VIN_B);

    const opciones = libro.getWorksheet(HOJA_SUCURSALES)!;
    expect(opciones.getRow(1).values).toEqual([undefined, 'ID Sucursal', 'Nombre']);
    expect(opciones.getCell('A2').value).toBe('101');
    expect(opciones.getCell('A4').value).toBe('119B');
    expect(opciones.getCell('B4').value).toBe('ACOPIO LONQUÉN');
    expect(opciones.getCell('A5').value).toBeNull();
  });

  it('should_write_a_single_dropdown_rule_when_template_has_more_than_nine_rows', async () => {
    const vehiculos = Array.from({ length: 12 }, (_, i) => ({ chasis: `VIN${String(i).padStart(14, '0')}` }));
    const libro = await crearPlantillaUbicaciones(vehiculos, SUCURSALES);
    const hoja = libro.getWorksheet(HOJA_PLANTILLA)! as unknown as { dataValidations: { model: Record<string, unknown> } };
    expect(Object.keys(hoja.dataValidations.model)).toEqual(['B2:B13']);

    // Al reabrir el archivo, cada fila de la columna Ubicación tiene la lista.
    const ExcelJS = (await import('exceljs')).default;
    const releido = new ExcelJS.Workbook();
    await releido.xlsx.load(await libro.xlsx.writeBuffer());
    const hojaReleida = releido.getWorksheet(HOJA_PLANTILLA)!;
    for (const celda of ['B2', 'B10', 'B13']) {
      expect(hojaReleida.getCell(celda).dataValidation).toMatchObject({ type: 'list', formulae: [`${HOJA_SUCURSALES}!$A$2:$A$4`] });
    }
    expect(hojaReleida.getCell('B14').dataValidation).toBeUndefined();
  });

  it('should_build_empty_template_without_dropdown_when_there_are_no_vehicles', async () => {
    const libro = await crearPlantillaUbicaciones([], SUCURSALES);
    const hoja = libro.getWorksheet(HOJA_PLANTILLA)!;
    expect(hoja.getCell('A1').value).toBe('VIN');
    expect(hoja.rowCount).toBe(1);
    expect(Object.keys((hoja as unknown as { dataValidations: { model: object } }).dataValidations.model)).toEqual([]);
  });
});

describe('rangoListaUbicacion', () => {
  it('should_cover_from_row_two_to_last_vehicle_row', () => {
    expect(rangoListaUbicacion(1)).toBe('B2:B2');
    expect(rangoListaUbicacion(797)).toBe('B2:B798');
  });
});
