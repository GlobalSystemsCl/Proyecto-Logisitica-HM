import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ExcelJS pesa ~1 MB: su primera carga puede pasar los 5 s del timeout con la suite en paralelo.
beforeAll(async () => {
  await import('exceljs');
}, 30_000);
import {
  analizarPlantillaUbicacion,
  codigoDesdeUbicacion,
  crearExportacionInventario,
  crearPlantillaUbicaciones,
  filasExportacionInventario,
  HOJA_PLANTILLA,
  HOJA_SUCURSALES,
  leerPlantillaUbicacion,
  opcionesSucursalPlantilla,
  rangoListaUbicacion,
  resumenCargaUbicaciones,
  separarFilasSinCambio,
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

  it('should_accept_any_number_of_rows_when_file_is_large', () => {
    // Sin tope (2026-12-18): antes se rechazaban más de 3000 filas.
    const filas = Array.from({ length: 5000 }, () => [VIN_A, '101']);
    const res = leerPlantillaUbicacion([['VIN', 'ID Sucursal'], ...filas]);
    expect(res.error).toBeUndefined();
    expect(res.filas).toHaveLength(5000);
  });
});

describe('separarFilasSinCambio', () => {
  it('should_skip_rows_whose_branch_is_the_current_location', () => {
    const res = separarFilasSinCambio(
      [
        { fila: 2, vin: VIN_A, ubicacion: '119B' },
        { fila: 3, vin: VIN_B, ubicacion: '101' },
        { fila: 4, vin: 'WBA3A5C50FF123456', ubicacion: '' },
      ],
      new Map([[VIN_A, 409], [VIN_B, 119], ['WBA3A5C50FF123456', 101]]),
      SUCURSALES,
    );
    expect(res.sinCambios).toBe(1);
    expect(res.filas.map((f) => f.fila)).toEqual([3, 4]);
  });

  it('should_keep_every_row_when_vehicles_have_no_location', () => {
    // Plantilla de ubicaciones: solo trae vehículos sin ubicación, así que no separa nada.
    const filas = [
      { fila: 2, vin: VIN_A, ubicacion: '101' },
      { fila: 3, vin: VIN_B, ubicacion: '119B' },
    ];
    const res = separarFilasSinCambio(filas, new Map([[VIN_A, null]]), SUCURSALES);
    expect(res).toEqual({ filas, sinCambios: 0 });
  });

  it('should_treat_row_as_unchanged_when_current_branch_is_deactivated', () => {
    const res = separarFilasSinCambio([{ fila: 2, vin: VIN_A, ubicacion: '130' }], new Map([[VIN_A, 130]]), SUCURSALES);
    expect(res.sinCambios).toBe(1);
    expect(res.filas).toEqual([]);
  });

  it('should_keep_row_when_code_is_unknown_or_vin_is_not_in_inventory', () => {
    const res = separarFilasSinCambio(
      [
        { fila: 2, vin: VIN_A, ubicacion: 'LONQUÉN' },
        { fila: 3, vin: VIN_B, ubicacion: '101' },
      ],
      new Map([[VIN_A, 119]]),
      SUCURSALES,
    );
    expect(res.sinCambios).toBe(0);
    expect(res.filas).toHaveLength(2);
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

  it('should_keep_the_template_message_when_there_are_no_unchanged_rows', () => {
    expect(resumenCargaUbicaciones({ movidos: 2, noActualizados: 1, sinUbicacion: 3, sinCambios: 0 })).toBe(
      '2 vehículo(s) cambiaron de ubicación. 1 no se actualizaron (ver detalle). 3 fila(s) sin ubicación quedaron igual.',
    );
  });

  it('should_mention_unchanged_rows_when_full_list_has_them', () => {
    expect(resumenCargaUbicaciones({ movidos: 2, noActualizados: 0, sinUbicacion: 0, sinCambios: 120 })).toBe(
      '2 vehículo(s) cambiaron de ubicación. 120 sin cambios (ya estaban en esa sucursal).',
    );
  });
});

describe('filasExportacionInventario', () => {
  it('should_list_all_vehicles_sorted_by_vin_with_current_branch_code', () => {
    const filas = filasExportacionInventario(
      [
        { chasis: VIN_B, marca: 'MAZDA', modelo: 'CX-5', ubicacion: 409 },
        { chasis: VIN_A, marca: 'HYUNDAI', modelo: 'TUCSON', ubicacion: null },
        { chasis: 'WBA3A5C50FF123456', ubicacion: 130 },
      ],
      SUCURSALES,
    );
    expect(filas).toEqual([
      { VIN: VIN_A, 'ID Sucursal': '', Marca: 'HYUNDAI', Modelo: 'TUCSON' },
      { VIN: VIN_B, 'ID Sucursal': '119B', Marca: 'MAZDA', Modelo: 'CX-5' },
      { VIN: 'WBA3A5C50FF123456', 'ID Sucursal': '130', Marca: '', Modelo: '' },
    ]);
  });

  it('should_use_location_id_when_branch_is_not_in_list', () => {
    const filas = filasExportacionInventario([{ chasis: VIN_A, ubicacion: 999 }], SUCURSALES);
    expect(filas[0]['ID Sucursal']).toBe('999');
  });

  it('should_return_empty_list_when_there_are_no_vehicles', () => {
    expect(filasExportacionInventario([], SUCURSALES)).toEqual([]);
  });
});

describe('crearExportacionInventario', () => {
  it('should_build_a_file_that_the_location_template_reader_accepts', async () => {
    const libro = await crearExportacionInventario(
      [
        { chasis: VIN_B, marca: 'MAZDA', modelo: 'CX-5', ubicacion: 101 },
        { chasis: VIN_A, marca: 'HYUNDAI', modelo: 'TUCSON', ubicacion: null },
      ],
      SUCURSALES,
    );

    const hoja = libro.getWorksheet(HOJA_PLANTILLA)!;
    expect(hoja.getRow(1).values).toEqual([undefined, 'VIN', 'ID Sucursal', 'Marca', 'Modelo']);
    expect(libro.getWorksheet(HOJA_SUCURSALES)!.getRow(1).values).toEqual([undefined, 'ID Sucursal', 'Nombre']);
    expect(Object.keys((hoja as unknown as { dataValidations: { model: object } }).dataValidations.model)).toEqual(['B2:B3']);

    // Releído como lo hace "Ubicación por Excel" (SheetJS, primera hoja).
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await libro.xlsx.writeBuffer(), { type: 'array' });
    expect(wb.SheetNames[0]).toBe(HOJA_PLANTILLA);
    const matriz: unknown[][] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    expect(leerPlantillaUbicacion(matriz).filas).toEqual([
      { fila: 2, vin: VIN_A, ubicacion: '' },
      { fila: 3, vin: VIN_B, ubicacion: '101' },
    ]);
  });

  it('should_build_empty_sheet_without_dropdown_when_there_are_no_vehicles', async () => {
    const libro = await crearExportacionInventario([], SUCURSALES);
    const hoja = libro.getWorksheet(HOJA_PLANTILLA)!;
    expect(hoja.getCell('A1').value).toBe('VIN');
    expect(Object.keys((hoja as unknown as { dataValidations: { model: object } }).dataValidations.model)).toEqual([]);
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
