import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseMock, fila } from '../mocks/supabase';

const admin = createSupabaseMock();

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => admin,
}));

const { TransportistaService, LIMITE_GUIAS, MENSAJE_TRANSPORTISTA_INVALIDO, MENSAJE_TRANSPORTISTA_REQUERIDO, limpiarConductor, validarConductor } =
  await import('@/services/transportista.service');

beforeEach(() => {
  admin.reset();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TransportistaService.listarActivos', () => {
  it('should_return_active_carriers_ordered_by_name', async () => {
    admin.results.transportista = [fila([{ id: 't1', nombre: 'Andes', rut: '76543210-3', activo: true }])];

    const res = await TransportistaService.listarActivos();

    expect(res).toHaveLength(1);
    expect(admin.callsTo('transportista')).toContainEqual(['eq', 'activo', true]);
    expect(admin.callsTo('transportista')).toContainEqual(['order', 'nombre', { ascending: true }]);
  });

  it('should_return_empty_list_when_query_fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.transportista = [{ data: null, error: { message: 'boom' } }];
    expect(await TransportistaService.listarActivos()).toEqual([]);
  });
});

describe('TransportistaService.crear', () => {
  it('should_store_normalized_rut_and_trimmed_name_when_data_is_valid', async () => {
    admin.results.transportista = [fila({ id: 't1', nombre: 'Transportes Andes', rut: '76543210-3', activo: true })];

    const res = await TransportistaService.crear('  Transportes   Andes ', '76.543.210-3', 'u-1');

    expect(res.success).toBe(true);
    expect(res.transportista?.id).toBe('t1');
    expect(admin.callsTo('transportista')).toContainEqual([
      'insert',
      { nombre: 'Transportes Andes', rut: '76543210-3', creado_por: 'u-1' },
    ]);
  });

  it('should_reject_invalid_rut_without_querying', async () => {
    const res = await TransportistaService.crear('Transportes Andes', '76.543.210-4', 'u-1');
    expect(res).toEqual({ success: false, error: 'El RUT no es válido. Revisa el dígito verificador.' });
    expect(admin.callsTo('transportista')).toHaveLength(0);
  });

  it('should_reject_short_name_without_querying', async () => {
    const res = await TransportistaService.crear(' ab ', '76543210-3', 'u-1');
    expect(res.success).toBe(false);
    expect(res.error).toContain('entre 3 y 120');
    expect(admin.callsTo('transportista')).toHaveLength(0);
  });

  it('should_report_duplicate_when_rut_already_exists', async () => {
    admin.results.transportista = [{ data: null, error: { message: 'duplicate', code: '23505' } }];
    const res = await TransportistaService.crear('Transportes Andes', '76543210-3', 'u-1');
    expect(res).toEqual({ success: false, error: 'Ya existe un transportista con ese RUT.' });
  });
});

describe('TransportistaService.validarAsignable', () => {
  it('should_require_a_carrier_when_id_is_missing', async () => {
    expect(await TransportistaService.validarAsignable(null)).toBe(MENSAJE_TRANSPORTISTA_REQUERIDO);
    expect(admin.callsTo('transportista')).toHaveLength(0);
  });

  it('should_return_null_when_carrier_is_active', async () => {
    admin.results.transportista = [fila({ id: 't1', activo: true })];
    expect(await TransportistaService.validarAsignable('t1')).toBeNull();
  });

  it('should_reject_when_carrier_is_inactive_or_unknown', async () => {
    admin.results.transportista = [fila({ id: 't1', activo: false }), fila(null)];
    expect(await TransportistaService.validarAsignable('t1')).toBe(MENSAJE_TRANSPORTISTA_INVALIDO);
    expect(await TransportistaService.validarAsignable('t2')).toBe(MENSAJE_TRANSPORTISTA_INVALIDO);
  });
});

describe('limpiarConductor y validarConductor', () => {
  it('should_return_null_for_empty_driver_and_accept_it', () => {
    expect(limpiarConductor('   ')).toBeNull();
    expect(validarConductor('   ')).toBeNull();
  });

  it('should_collapse_spaces_and_validate_length', () => {
    expect(limpiarConductor('  Pedro   Soto ')).toBe('Pedro Soto');
    expect(validarConductor('Al')).toBe('El nombre del transportista debe tener entre 3 y 120 caracteres.');
  });
});

describe('TransportistaService.listarEmpresas', () => {
  it('should_return_companies_with_trucks_sorted_by_plate', async () => {
    admin.results.transportista = [
      fila([
        {
          id: 'e1',
          nombre: 'Sur',
          rut: '76543210-3',
          activo: true,
          camiones: [
            { id: 'c2', patente: 'ZZZZ99', transportista_id: 'e1', conductor_nombre: null, activo: true },
            { id: 'c1', patente: 'ABCD12', transportista_id: 'e1', conductor_nombre: null, activo: true },
          ],
        },
        { id: 'e2', nombre: 'Norte', rut: '11111111-1', activo: false, camiones: null },
      ]),
    ];
    const res = await TransportistaService.listarEmpresas();
    expect(res[0].camiones.map((c) => c.patente)).toEqual(['ABCD12', 'ZZZZ99']);
    expect(res[1].camiones).toEqual([]);
  });

  it('should_return_empty_when_query_fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.transportista = [{ data: null, error: { message: 'boom' } }];
    expect(await TransportistaService.listarEmpresas()).toEqual([]);
  });
});

describe('TransportistaService.actualizarEmpresa', () => {
  it('should_update_trimmed_name_and_state', async () => {
    const res = await TransportistaService.actualizarEmpresa('e1', { nombre: '  Transportes   Sur ', activo: false });
    expect(res).toEqual({ success: true });
    expect(admin.callsTo('transportista')).toContainEqual(['update', { nombre: 'Transportes Sur', activo: false }]);
  });

  it('should_reject_too_short_name_without_querying', async () => {
    const res = await TransportistaService.actualizarEmpresa('e1', { nombre: 'ab' });
    expect(res.success).toBe(false);
    expect(admin.callsTo('transportista')).toHaveLength(0);
  });
});

describe('TransportistaService.crearCamion', () => {
  it('should_insert_normalized_plate_and_driver', async () => {
    admin.results.camion = [fila({ id: 'c1', patente: 'ABCD12', transportista_id: 'e1', conductor_nombre: 'Pedro', activo: true })];
    const res = await TransportistaService.crearCamion('e1', 'abcd-12', ' Pedro ', 'u-1');
    expect(res.success).toBe(true);
    expect(admin.callsTo('camion')).toContainEqual([
      'insert',
      { transportista_id: 'e1', patente: 'ABCD12', conductor_nombre: 'Pedro', creado_por: 'u-1' },
    ]);
  });

  it('should_report_duplicate_plate', async () => {
    admin.results.camion = [{ data: null, error: { message: 'dup', code: '23505' } }];
    const res = await TransportistaService.crearCamion('e1', 'ABCD12', null, 'u-1');
    expect(res).toEqual({ success: false, error: 'Ya existe un camión con la patente ABCD-12.' });
  });

  it('should_reject_invalid_plate_without_querying', async () => {
    const res = await TransportistaService.crearCamion('e1', '123', null, 'u-1');
    expect(res.success).toBe(false);
    expect(admin.callsTo('camion')).toHaveLength(0);
  });
});

describe('TransportistaService.actualizarCamion', () => {
  it('should_update_driver_and_state', async () => {
    const res = await TransportistaService.actualizarCamion('c1', { conductorNombre: '', activo: false });
    expect(res).toEqual({ success: true });
    expect(admin.callsTo('camion')).toContainEqual(['update', { conductor_nombre: null, activo: false }]);
  });
});

describe('TransportistaService.resolverTransporte', () => {
  const camion = (o: Record<string, unknown> = {}) =>
    fila({ activo: true, transportista_id: 'e1', empresa: { activo: true }, ...o });
  const resolver = (o: { transportistaId?: string; patente?: string | null; conductorNombre?: string | null } = {}) =>
    TransportistaService.resolverTransporte({ transportistaId: 'e1', patente: 'ABCD12', conductorNombre: null, ...o });

  it('should_return_company_plate_and_cleaned_driver', async () => {
    admin.results.camion = [camion()];
    expect(await resolver({ patente: 'abcd-12', conductorNombre: ' Ana  Paz ' })).toEqual({
      ok: true,
      datos: { transportista_id: 'e1', patente_camion: 'ABCD12', conductor_nombre: 'Ana Paz' },
    });
  });

  it('should_leave_plate_and_driver_empty_when_not_given', async () => {
    admin.results.transportista = [fila({ id: 'e1', activo: true })];
    expect(await resolver({ patente: ' ' })).toEqual({
      ok: true,
      datos: { transportista_id: 'e1', patente_camion: null, conductor_nombre: null },
    });
    admin.results.camion = [camion()];
    expect(await resolver()).toMatchObject({ ok: true, datos: { patente_camion: 'ABCD12', conductor_nombre: null } });
  });

  it('should_require_an_active_company', async () => {
    expect(await TransportistaService.resolverTransporte(null)).toEqual({ ok: false, error: MENSAJE_TRANSPORTISTA_REQUERIDO });
    expect(await resolver({ transportistaId: '' })).toEqual({ ok: false, error: MENSAJE_TRANSPORTISTA_REQUERIDO });
    admin.results.transportista = [fila({ id: 'e1', activo: false })];
    expect(await resolver({ patente: null })).toEqual({ ok: false, error: MENSAJE_TRANSPORTISTA_INVALIDO });
  });

  it('should_reject_invalid_unknown_inactive_or_foreign_trucks', async () => {
    expect((await resolver({ patente: '12' })).ok).toBe(false);
    admin.results.camion = [fila(null), camion({ activo: false }), camion({ transportista_id: 'e2' })];
    expect(await resolver()).toMatchObject({ error: 'La patente ABCD-12 no está registrada. Regístrala con su empresa de transporte.' });
    expect(await resolver()).toMatchObject({ error: 'El camión ABCD-12 o su empresa están desactivados.' });
    expect(await resolver()).toMatchObject({ error: 'El camión ABCD-12 pertenece a otra empresa de transporte.' });
  });
});

describe('TransportistaService.buscarGuias', () => {
  const base = { patente_camion: null, conductor_nombre: null, fecha_despacho: '2026-12-15T12:00:00Z', anulada_en: null, solicitud: null, traslado: null };
  const auto = { chasis: 'CH1', patente: null, marca: 'Baic', modelo: 'X35', anio: 2026 };
  const empresa = (id: string) => ({ id, nombre: id, rut: '76543210-3' });

  it('should_return_requests_and_transfers_of_every_company_when_searching_by_number', async () => {
    admin.results.guia_despacho = [fila([
      { ...base, id: 'g1', numero: 'G_1', empresa: empresa('a'), solicitud: { id: 's1', sucursal: 101, codigo_sucursal: '101', numero: 15, titulo_evento: null, destino: { nombre: 'Sur' }, vehiculos: [{ vehiculo: auto }] } },
      { ...base, id: 'g2', numero: 'G_1', empresa: empresa('b'), anulada_en: '2026-12-15T13:00:00Z', traslado: { id: 't1', numero: 7, destino: { nombre: 'Norte' }, vehiculos: [] } },
    ])];

    const r = await TransportistaService.buscarGuias({ numero: ' G_1 ' });

    expect(r).toMatchObject({ success: true, hayMas: false, despachos: [
      { tipo: 'solicitud', codigo: '101-15', destino: 'Sur', vehiculo: 'Baic X35', anulada: false, empresa: { id: 'a' } },
      { tipo: 'traslado', codigo: 'T-7', vehiculo: null, anulada: true, empresa: { id: 'b' } },
    ] });
    expect(admin.callsTo('guia_despacho')).toContainEqual(['ilike', 'numero', '%G\\_1%']);
  });

  it('should_filter_by_company_and_tell_when_there_are_more', async () => {
    const s = { id: 's1', sucursal: 101, codigo_sucursal: '101', numero: 1, titulo_evento: 'Expo', destino: null, vehiculos: null };
    admin.results.guia_despacho = [fila(Array.from({ length: LIMITE_GUIAS + 1 }, (_, i) => ({ ...base, id: String(i), numero: '1', empresa: empresa('a'), solicitud: s })))];
    const r = await TransportistaService.buscarGuias({ transportistaId: 'a' });
    expect(r.success && r.hayMas && r.despachos.length).toBe(LIMITE_GUIAS);
    expect(r.success && r.despachos[0].destino).toBe('Expo');
    expect(admin.callsTo('guia_despacho')).toContainEqual(['eq', 'transportista_id', 'a']);
  });

  it('should_not_query_without_filters_and_report_database_errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await TransportistaService.buscarGuias({ numero: '  ' })).success).toBe(false);
    expect(admin.callsTo('guia_despacho')).toHaveLength(0);
    admin.results.guia_despacho = [{ data: null, error: { message: 'x' } }];
    expect((await TransportistaService.buscarGuias({ numero: '1' })).success).toBe(false);
  });
});
