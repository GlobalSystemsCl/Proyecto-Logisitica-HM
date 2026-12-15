import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseMock, fila, filaConCount, type MockResult, type SupabaseMock } from '../mocks/supabase';
import { cuerpoFuncion, leerMigracion } from '../mocks/sql';
import {
  SolicitudesService,
  ESTADOS_ACTIVOS_RESERVA,
  ESTADOS_ACTIVOS_TRASLADO,
  ESTADOS_BLOQUEAN_VEHICULO,
  horasRestantesInsistencia,
  type SolicitudMinima,
} from '@/services/solicitudes.service';
import { MENSAJE_SOLICITUD_CERRADA } from '@/lib/estadosSolicitud';

const admin: SupabaseMock = createSupabaseMock();
/** El mock cumple el contrato mínimo que el servicio espera de un `SupabaseClient`. */
const adminClient = admin as unknown as SupabaseClient;

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => admin,
}));

const USUARIO_ID = 'u-1';
const BUCKET = 'solicitud-documentos';

function errorResult(message: string): MockResult {
  return { data: null, error: { message } };
}

function minimo(overrides: Partial<SolicitudMinima> = {}): SolicitudMinima {
  return {
    id: 's-1',
    estado: 'pendiente',
    sucursal: 1,
    sucursal_destino: 2,
    ejecutivo_id: null,
    jefe_local_id: null,
    logistica_id: null,
    tipo_solicitud: 'venta',
    posicion_prioridad: null,
    fecha_tentativa_despacho: null,
    fecha_despacho: null,
    fecha_entrega: null,
    fecha_inicio_transito: null,
    ...overrides,
  };
}

function rawRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 's-1',
    sucursal: 1,
    sucursal_destino: 2,
    estado: 'pendiente',
    tipo_solicitud: 'venta',
    posicion_prioridad: null,
    ejecutivo_id: null,
    jefe_local_id: null,
    logistica_id: null,
    fecha_creacion: '2026-01-01T10:00:00Z',
    fecha_tentativa_despacho: null,
    fecha_despacho: null,
    fecha_entrega: null,
    fecha_limite: null,
    motivo_cancelacion: null,
    direccion_evento: null,
    titulo_evento: null,
    suc: { nombre: 'Sucursal Norte' },
    destino: { nombre: 'Sucursal Sur' },
    ejecutivo: null,
    jefe: null,
    logistica: null,
    solicitud_vehiculo: [
      {
        id: 'sv-1',
        disponibilidad: 'reservado',
        vehiculo: {
          chasis: 'WBA3A5C50FF123456',
          patente: 'ABC123',
          marca: 'Toyota',
          modelo: 'Corolla',
          anio: 2020,
          color: 'Rojo',
        },
      },
    ],
    ...overrides,
  };
}

function spyRegistrarAuditoria() {
  return vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);
}

function archivo(overrides: Record<string, unknown> = {}) {
  return {
    nombre: 'documento.pdf',
    tipo: 'application/pdf',
    tamano: 1024,
    buffer: new TextEncoder().encode('%PDF-1.7 prueba').buffer,
    ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('ESTADOS_ACTIVOS_RESERVA', () => {
  it('should_incluir_todos_los_estados_con_vehiculo_reservado', () => {
    expect([...ESTADOS_ACTIVOS_RESERVA]).toEqual([
      'pendiente_aprobacion',
      'aprobada',
      'pendiente',
      'priorizada',
      'asignada',
      'calendarizada',
      'despachada',
      'en_transito',
    ]);
  });

  it('should_match_the_database_list_of_reservation_states', () => {
    // Brecha 011: la app y la BD deben considerar los mismos estados.
    const funcion = cuerpoFuncion(
      leerMigracion('migrations', '20261013130000_brecha_011_recalculo_slots_unificado.sql'),
      'fn_estados_reserva_activos'
    );
    const enSql = [...funcion.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(enSql).toEqual([...ESTADOS_ACTIVOS_RESERVA]);
  });
});

describe('ESTADOS_BLOQUEAN_VEHICULO', () => {
  it('should_add_received_requests_to_the_reservation_states', () => {
    expect([...ESTADOS_BLOQUEAN_VEHICULO]).toEqual([...ESTADOS_ACTIVOS_RESERVA, 'entregada']);
  });

  it('should_match_every_database_check_of_vehicle_availability', () => {
    // Hallazgos #1 y #44: la app y la BD deben bloquear los mismos estados.
    const sql = leerMigracion('migrations', '20261112140000_reserva_incluye_recepcionada.sql');
    const vigente = leerMigracion('migrations', '20261215120000_un_vehiculo_por_solicitud.sql');
    for (const nombre of ['fn_validar_reserva_unica_vehiculo', 'fn_validar_vehiculo_trasladable', 'fn_vehiculos_disponibles_traslado']) {
      const cuerpo = cuerpoFuncion(vigente, nombre) || cuerpoFuncion(sql, nombre);
      const lista = cuerpo.match(/s\.estado in \(([^)]*)\)/)?.[1] ?? '';
      const enSql = [...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
      expect(enSql, nombre).toEqual([...ESTADOS_BLOQUEAN_VEHICULO]);
    }
  });
});

describe('SolicitudesService.getUsuarioRolSucursal', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_rol_y_sucursal_del_usuario', async () => {
    admin.results.usuario = [fila({ rol: 'ejecutivo', sucursal_id: 3 })];
    const res = await SolicitudesService.getUsuarioRolSucursal(adminClient, USUARIO_ID);
    expect(res).toEqual({ rol: 'ejecutivo', sucursal_id: 3 });
    expect(admin.callsTo('usuario')).toContainEqual(['select', 'rol, sucursal_id']);
    expect(admin.callsTo('usuario')).toContainEqual(['eq', 'id', USUARIO_ID]);
  });

  it('should_devolver_null_cuando_no_hay_usuario', async () => {
    admin.results.usuario = [fila(null)];
    const res = await SolicitudesService.getUsuarioRolSucursal(adminClient, USUARIO_ID);
    expect(res).toBeNull();
  });

  it('should_devolver_null_con_error_de_bd', async () => {
    admin.results.usuario = [errorResult('boom')];
    const res = await SolicitudesService.getUsuarioRolSucursal(adminClient, USUARIO_ID);
    expect(res).toBeNull();
  });
});

describe('SolicitudesService.getJefeLocalDeSucursal', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_el_jefe_a_cargo_de_la_sucursal', async () => {
    admin.results.sucursal = [fila({ usuario_id: 'u-22' })];
    admin.results.usuario = [fila({ id: 'u-22' })];
    const res = await SolicitudesService.getJefeLocalDeSucursal(5);
    expect(res).toBe('u-22');
    expect(admin.callsTo('sucursal')).toContainEqual(['eq', 'id', 5]);
    expect(admin.callsTo('usuario')).toContainEqual(['eq', 'rol', 'jefe_local']);
  });

  it('should_usar_el_jefe_con_sucursal_base_cuando_no_hay_encargado', async () => {
    admin.results.sucursal = [fila({ usuario_id: null })];
    admin.results.usuario = [fila([{ id: 'u-9' }])];
    const res = await SolicitudesService.getJefeLocalDeSucursal(5);
    expect(res).toBe('u-9');
    expect(admin.callsTo('usuario')).toContainEqual(['eq', 'sucursal_id', 5]);
  });

  it('should_ignorar_encargado_que_no_es_jefe_local_y_continuar', async () => {
    admin.results.sucursal = [fila({ usuario_id: 'u-admin' })];
    admin.results.usuario = [fila(null), fila([{ id: 'u-44' }])];
    const res = await SolicitudesService.getJefeLocalDeSucursal(5);
    expect(res).toBe('u-44');
  });

  it('should_no_consultar_la_tabla_inexistente_usuario_sucursal', async () => {
    admin.results.sucursal = [fila({ usuario_id: null })];
    admin.results.usuario = [fila([])];
    await SolicitudesService.getJefeLocalDeSucursal(5);
    expect(admin.callsTo('usuario_sucursal')).toHaveLength(0);
  });

  it('should_devolver_null_sin_jefe_local', async () => {
    admin.results.sucursal = [fila({ usuario_id: null })];
    admin.results.usuario = [fila([])];
    const res = await SolicitudesService.getJefeLocalDeSucursal(5);
    expect(res).toBeNull();
  });

  it('should_devolver_null_con_error_de_bd', async () => {
    admin.results.sucursal = [errorResult('boom')];
    admin.results.usuario = [errorResult('boom')];
    const res = await SolicitudesService.getJefeLocalDeSucursal(5);
    expect(res).toBeNull();
  });
});

describe('SolicitudesService.getSolicitudes', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_mapear_solicitudes_completas', async () => {
    admin.results.solicitud = [
      fila([
        rawRow({
          ejecutivo: { nombre: 'Ana', apellido: 'Pérez' },
        }),
      ]),
    ];
    const res = await SolicitudesService.getSolicitudes();
    expect(res).toHaveLength(1);
    expect(res[0].id).toBe('s-1');
    expect(res[0].sucursal_nombre).toBe('Sucursal Norte');
    expect(res[0].sucursal_destino_nombre).toBe('Sucursal Sur');
    expect(res[0].ejecutivo_nombre).toBe('Ana Pérez');
    expect(res[0].vehiculos[0]).toEqual({
      solicitud_vehiculo_id: 'sv-1',
      disponibilidad: 'reservado',
      numero_guia: null,
      sucursal_origen: null,
      sucursal_origen_nombre: null,
      sucursal_origen_zona_id: null,
      patente: 'ABC123',
      chasis: 'WBA3A5C50FF123456',
      marca: 'Toyota',
      modelo: 'Corolla',
      anio: 2020,
      color: 'Rojo',
      ubicacion: null,
    });
  });

  it('should_devolver_lista_vacia_con_error_de_bd', async () => {
    admin.results.solicitud = [errorResult('boom')];
    const res = await SolicitudesService.getSolicitudes();
    expect(res).toEqual([]);
  });

  it('should_ignorar_vehiculos_sin_relacion', async () => {
    admin.results.solicitud = [
      fila([
        rawRow({
          solicitud_vehiculo: [{ id: 'sv-2', disponibilidad: 'liberado', vehiculo: null }],
        }),
      ]),
    ];
    const res = await SolicitudesService.getSolicitudes();
    expect(res[0].vehiculos).toEqual([]);
  });
});

describe('SolicitudesService.getSolicitudes: paginación y filtros de despacho', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_read_all_pages_ordered_with_id_tiebreak_when_there_are_more_than_1000', async () => {
    const pagina = (desde: number, n: number) => Array.from({ length: n }, (_, i) => rawRow({ id: `s-${desde + i}` }));
    admin.results.solicitud = [fila(pagina(0, 1000)), fila(pagina(1000, 5))];

    const res = await SolicitudesService.getSolicitudes();

    expect(res).toHaveLength(1005);
    const llamadas = admin.callsTo('solicitud');
    expect(llamadas.filter((c) => c[0] === 'order').map((c) => c[1])).toEqual(['fecha_creacion', 'id']);
    expect(llamadas.filter((c) => c[0] === 'range').map((c) => c[1])).toEqual([0, 1000]);
  });

  it('should_filter_dispatch_date_with_one_day_margin_when_option_is_given', async () => {
    admin.results.solicitud = [fila([])];

    await SolicitudesService.getSolicitudes({ despachadasDesde: '2026-10-01', despachadasHasta: '2026-10-15' });

    const llamadas = admin.callsTo('solicitud');
    expect(llamadas).toContainEqual(['gte', 'fecha_despacho', '2026-09-30']);
    expect(llamadas).toContainEqual(['lte', 'fecha_despacho', '2026-10-16T23:59:59.999Z']);
  });
});

describe('SolicitudesService.getVehiculosInventario', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_marcar_reservados_activos_y_excluir_vendidos', async () => {
    admin.results.vehiculo = [
      fila([
        { id: 'v1', chasis: 'WBA3A5C50FF123456', patente: 'AAA111', marca: 'Toyota', modelo: 'Corolla', anio: 2020, color: 'Rojo', ubicacion: 1 },
        { id: 'v2', chasis: 'WBA3A5C50FF123457', patente: 'BBB222', marca: 'Honda', modelo: 'Civic', anio: 2021, color: 'Negro', ubicacion: 1 },
        { id: 'v3', chasis: 'WBA3A5C50FF123458', patente: 'CCC333', marca: 'Ford', modelo: 'Focus', anio: 2019, color: 'Blanco', ubicacion: 2 },
      ]),
    ];
    admin.results.solicitud_vehiculo = [fila([{ vehiculo_id: 'v1' }]), fila([{ vehiculo_id: 'v3' }])];
    const res = await SolicitudesService.getVehiculosInventario();
    const map = new Map(res.map((v) => [v.id, v]));
    expect(res).toHaveLength(2);
    expect(map.get('v1')?.reservado_en_activa).toBe(true);
    expect(map.get('v2')?.reservado_en_activa).toBe(false);
    expect(map.has('v3')).toBe(false);
  });

  it('should_include_occupying_request_number_when_vehicle_is_reserved', async () => {
    admin.results.vehiculo = [
      fila([
        { id: 'v1', chasis: 'WBA3A5C50FF123456', patente: null, marca: 'BAIC', modelo: 'X35', anio: 2025, color: null, ubicacion: 135 },
        { id: 'v2', chasis: 'WBA3A5C50FF123457', patente: null, marca: 'BAIC', modelo: 'X55', anio: 2025, color: null, ubicacion: 135 },
      ]),
    ];
    admin.results.solicitud_vehiculo = [
      fila([{ vehiculo_id: 'v1', solicitud: { id: 's-1', sucursal: 409, numero: 7, codigo_sucursal: '119B' } }]),
      fila([]),
    ];

    const res = await SolicitudesService.getVehiculosInventario();

    expect(res.find((v) => v.id === 'v1')?.solicitud_ocupante).toBe('119B-7');
    expect(res.find((v) => v.id === 'v2')?.solicitud_ocupante).toBeNull();
  });

  it('should_mark_vehicle_as_busy_when_it_is_in_an_internal_transfer', async () => {
    admin.results.vehiculo = [
      fila([{ id: 'v1', chasis: 'WBA3A5C50FF123456', patente: null, marca: 'BAIC', modelo: 'X35', anio: 2025, color: null, ubicacion: 135 }]),
    ];
    admin.results.solicitud_vehiculo = [fila([]), fila([])];
    admin.results.traslado_interno_vehiculo = [fila([{ vehiculo_id: 'v1', traslado: { id: 't-1', numero: 15 } }])];

    const [v] = await SolicitudesService.getVehiculosInventario();

    expect(v).toMatchObject({ reservado_en_activa: true, solicitud_ocupante: null, traslado_ocupante: 'T-15' });
    expect(admin.callsTo('traslado_interno_vehiculo')).toContainEqual(['in', 'traslado.estado', [...ESTADOS_ACTIVOS_TRASLADO]]);
  });

  it('should_treat_vehicles_of_received_requests_as_reserved_when_listing_inventory', async () => {
    admin.results.vehiculo = [fila([])];
    admin.results.solicitud_vehiculo = [fila([]), fila([])];

    await SolicitudesService.getVehiculosInventario();

    expect(admin.callsTo('solicitud_vehiculo')).toContainEqual(['in', 'solicitud.estado', [...ESTADOS_BLOQUEAN_VEHICULO]]);
  });

  it('should_include_vehicles_beyond_first_1000_when_inventory_is_large', async () => {
    const pagina = (desde: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `v${desde + i}`, chasis: `CH${String(desde + i).padStart(5, '0')}`, patente: null,
        marca: 'Toyota', modelo: 'Yaris', anio: 2025, color: null, ubicacion: null,
      }));
    admin.results.vehiculo = [fila(pagina(0, 1000)), fila(pagina(1000, 1000)), fila(pagina(2000, 261))];
    admin.results.solicitud_vehiculo = [fila([]), fila([])];

    const res = await SolicitudesService.getVehiculosInventario();

    expect(res).toHaveLength(2261);
    expect(res.some((v) => v.chasis === 'CH02260')).toBe(true);
    const llamadas = admin.callsTo('vehiculo');
    expect(llamadas.find((c) => c[0] === 'order')?.[1]).toBe('chasis');
    expect(llamadas.filter((c) => c[0] === 'range').map((c) => c[1])).toEqual([0, 1000, 2000]);
    expect(llamadas.some((c) => c[0] === 'limit')).toBe(false);
  });

  it('should_devolver_lista_vacia_con_error_en_vehiculos', async () => {
    admin.results.vehiculo = [errorResult('boom')];
    const res = await SolicitudesService.getVehiculosInventario();
    expect(res).toEqual([]);
  });

  it('should_continuar_sin_reservas_si_la_consulta_de_reservas_falla', async () => {
    admin.results.vehiculo = [
      fila([{ id: 'v1', chasis: 'WBA3A5C50FF123456', patente: 'AAA111', marca: 'Toyota', modelo: 'Corolla', anio: 2020, color: 'Rojo', ubicacion: 1 }]),
    ];
    admin.results.solicitud_vehiculo = [errorResult('boom'), fila([])];
    const res = await SolicitudesService.getVehiculosInventario();
    expect(res).toHaveLength(1);
    expect(res[0].reservado_en_activa).toBe(false);
  });
});

describe('SolicitudesService.getSolicitudById', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_solicitud_minima', async () => {
    admin.results.solicitud = [fila(minimo())];
    const res = await SolicitudesService.getSolicitudById('s-1');
    expect(res).toMatchObject({ id: 's-1', estado: 'pendiente', sucursal: 1 });
  });

  it('should_devolver_null_si_no_existe', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.getSolicitudById('s-1');
    expect(res).toBeNull();
  });

  it('should_devolver_null_con_error_de_bd', async () => {
    admin.results.solicitud = [errorResult('boom')];
    const res = await SolicitudesService.getSolicitudById('s-1');
    expect(res).toBeNull();
  });
});

describe('SolicitudesService.getSolicitudCompleta', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_mapear_solicitud_completa', async () => {
    admin.results.solicitud = [fila(rawRow())];
    const res = await SolicitudesService.getSolicitudCompleta('s-1');
    expect(res?.id).toBe('s-1');
    expect(res?.sucursal_nombre).toBe('Sucursal Norte');
  });

  it('should_devolver_null_si_no_existe', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.getSolicitudCompleta('s-1');
    expect(res).toBeNull();
  });
});

describe('SolicitudesService.createSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
    vi.spyOn(SolicitudesService, 'validarVehiculosConUbicacion').mockResolvedValue(null);
  });

  it('should_reject_when_a_vehicle_has_no_origin_branch', async () => {
    vi.mocked(SolicitudesService.validarVehiculosConUbicacion).mockResolvedValue('sin ubicación');
    admin.results.solicitud_vehiculo = [fila([])];
    const res = await SolicitudesService.createSolicitud({ sucursal: 1, tipo_solicitud: 'venta' }, 'v-1', USUARIO_ID);
    expect(res).toEqual({ success: false, error: 'sin ubicación' });
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'insert')).toBe(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_rechazar_sin_vehiculos', async () => {
    const res = await SolicitudesService.createSolicitud({ sucursal: 1, tipo_solicitud: 'venta', ejecutivo_id: USUARIO_ID }, '', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/seleccionar un vehículo/);
    expect(admin.calls).toHaveLength(0);
  });

  it('should_crear_solicitud_de_venta_con_reserva_y_slots', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([]), fila(null)];
    admin.results.sucursal = [fila({ slots: 5, slots_ocupados: 1 })];
    admin.results.solicitud = [fila({ id: 's-nueva' }), fila(rawRow({ id: 's-nueva' }))];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.createSolicitud(
      {
        sucursal: 1,
        sucursal_destino: 2,
        tipo_solicitud: 'venta',
        ejecutivo_id: USUARIO_ID,
        fecha_limite: ' 2026-02-01 ',
        observacion: ' entrega rápida ',
      },
      'v-1',
      USUARIO_ID
    );

    expect(res.success).toBe(true);
    expect(res.solicitud?.id).toBe('s-nueva');
    const insert = admin.callsTo('solicitud').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toMatchObject({
      sucursal: 1,
      sucursal_destino: 2,
      tipo_solicitud: 'venta',
      estado: 'pendiente_aprobacion',
      ejecutivo_id: USUARIO_ID,
      fecha_limite: '2026-02-01',
      creado_por: USUARIO_ID,
    });
    const svInsert = admin.callsTo('solicitud_vehiculo').find((c) => c[0] === 'insert');
    expect(svInsert?.[1]).toEqual({ solicitud_id: 's-nueva', vehiculo_id: 'v-1', disponibilidad: 'reservado' });
    const obs = admin.callsTo('observacion').find((c) => c[0] === 'insert');
    expect(obs?.[1]).toEqual({ solicitud_id: 's-nueva', usuario_id: USUARIO_ID, observacion: 'entrega rápida' });
  });

  it('should_save_jefe_local_as_creator_when_delegating_to_an_ejecutivo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([]), fila(null)];
    admin.results.solicitud = [fila({ id: 's-deleg' }), fila(rawRow({ id: 's-deleg' }))];
    spyRegistrarAuditoria();

    await SolicitudesService.createSolicitud(
      { sucursal: 1, tipo_solicitud: 'venta', sucursal_destino: 1, ejecutivo_id: 'ejec-delegado', jefe_local_id: 'jefe-1', estado: 'aprobada' },
      'v-1',
      'jefe-1'
    );

    const insert = admin.callsTo('solicitud').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toMatchObject({ ejecutivo_id: 'ejec-delegado', creado_por: 'jefe-1' });
  });

  it('should_map_creator_name_from_the_creado_por_join', async () => {
    admin.results.solicitud = [fila(rawRow({ id: 's-9', creado_por: 'jefe-1', creador: { nombre: 'Ana', apellido: 'Díaz' } }))];
    const sol = await SolicitudesService.getSolicitudCompleta('s-9');
    expect(sol).toMatchObject({ creado_por: 'jefe-1', creado_por_nombre: 'Ana Díaz' });
  });

  it('should_para_evento_guardar_direccion_y_titulo_sin_sucursal_destino', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([]), fila(null)];
    admin.results.solicitud = [fila({ id: 's-evento' }), fila(rawRow({ id: 's-evento', sucursal_destino: null }))];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.createSolicitud(
      {
        sucursal: 1,
        tipo_solicitud: 'evento',
        direccion_evento: ' Av. Siempre Viva ',
        titulo_evento: ' Entrega showroom ',
      },
      'v-1',
      USUARIO_ID
    );

    expect(res.success).toBe(true);
    const insert = admin.callsTo('solicitud').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toMatchObject({
      sucursal: 1,
      tipo_solicitud: 'evento',
      direccion_evento: 'Av. Siempre Viva',
      titulo_evento: 'Entrega showroom',
    });
    expect(insert?.[1]).not.toHaveProperty('sucursal_destino');
  });

  it('should_rechazar_vehiculos_reservados_en_otra_solicitud', async () => {
    admin.results.solicitud_vehiculo = [fila([{ vehiculo_id: 'v-1' }])];
    const res = await SolicitudesService.createSolicitud({ sucursal: 1, tipo_solicitud: 'venta' }, 'v-1', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('Ese vehículo ya está reservado en otra solicitud activa.');
  });

  it('should_auditar_la_delegacion_when_hay_ejecutivo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([]), fila(null)];
    admin.results.solicitud = [fila({ id: 's-delegada' }), fila(rawRow({ id: 's-delegada' }))];
    const spy = spyRegistrarAuditoria();

    const res = await SolicitudesService.createSolicitud(
      { sucursal: 1, sucursal_destino: 2, tipo_solicitud: 'venta', ejecutivo_id: 'e-9', jefe_local_id: 'jefe-1' },
      'v-1',
      'jefe-1'
    );

    expect(res.success).toBe(true);
    expect(spy).toHaveBeenCalledWith(
      'jefe-1',
      'solicitud',
      's-delegada',
      'delegacion',
      null,
      { ejecutivo_id: 'e-9', jefe_local_id: 'jefe-1' }
    );
  });

  it('should_no_auditar_delegacion_when_el_jefe_se_queda_con_la_solicitud', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([]), fila(null)];
    admin.results.solicitud = [fila({ id: 's-sin-delegar' }), fila(rawRow({ id: 's-sin-delegar' }))];
    const spy = spyRegistrarAuditoria();

    const res = await SolicitudesService.createSolicitud(
      { sucursal: 1, sucursal_destino: 2, tipo_solicitud: 'venta', ejecutivo_id: null, jefe_local_id: 'jefe-1' },
      'v-1',
      'jefe-1'
    );

    expect(res.success).toBe(true);
    expect(spy.mock.calls.some((c) => c[3] === 'delegacion')).toBe(false);
  });

  it('should_crear_solicitud_aunque_destino_este_sin_slots_disponibles', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([]), fila(null)];
    admin.results.solicitud = [fila({ id: 's-sin-slots' }), fila(rawRow({ id: 's-sin-slots' }))];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.createSolicitud(
      { sucursal: 1, sucursal_destino: 2, tipo_solicitud: 'venta' },
      'v-1',
      USUARIO_ID
    );

    expect(res.success).toBe(true);
    expect(res.solicitud?.id).toBe('s-sin-slots');
    expect(admin.callsTo('sucursal')).toHaveLength(0);
  });

  it('should_rechazar_si_falla_la_verificacion_de_disponibilidad', async () => {
    admin.results.solicitud_vehiculo = [errorResult('sin conexión')];
    const res = await SolicitudesService.createSolicitud({ sucursal: 1, tipo_solicitud: 'venta' }, 'v-1', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/^No se pudo verificar la disponibilidad del vehículo\./);
    expect(res.error).not.toContain('sin conexión');
  });

  it('should_revertir_solicitud_si_falla_la_reserva_de_vehiculos', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([]), errorResult('viola unique')];
    admin.results.sucursal = [fila({ slots: 5, slots_ocupados: 1 })];
    admin.results.solicitud = [fila({ id: 's-x' }), fila(null)];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.createSolicitud(
      { sucursal: 1, sucursal_destino: 2, tipo_solicitud: 'venta' },
      'v-1',
      USUARIO_ID
    );
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/^No se pudo reservar el vehículo\./);
    expect(res.error).not.toContain('viola unique');
    const del = admin.callsTo('solicitud').find((c) => c[0] === 'delete');
    expect(del).toBeDefined();
    expect(admin.callsTo('solicitud')).toContainEqual(['eq', 'id', 's-x']);
  });
});

describe('SolicitudesService.priorizarSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.priorizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: false, error: 'Solicitud no encontrada.' });
  });

  it('should_rechazar_estado_no_priorizable', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' }))];
    const res = await SolicitudesService.priorizarSolicitud('s-1', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('Solo las solicitudes Pendientes o Aprobadas pueden priorizarse.');
  });

  it('should_priorizar_al_inicio_con_cola_vacia', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo()), fila([]), fila(null)];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.priorizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true, posicion: 1 });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toEqual({ estado: 'priorizada', posicion_prioridad: 1 });
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_priorizar_despues_de_la_ultima_posicion', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo()),
      fila([
        { id: 'b', posicion_prioridad: 1 },
        { id: 'c', posicion_prioridad: 2 },
      ]),
      fila(null),
    ];
    spyRegistrarAuditoria();
    const res = await SolicitudesService.priorizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true, posicion: 3 });
  });

  it('should_sanear_cola_con_posiciones_negativas', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo()),
      fila([
        { id: 'a', posicion_prioridad: -1 },
        { id: 'b', posicion_prioridad: 2 },
      ]),
      fila(null),
      fila(null),
      fila(null),
      fila(null),
    ];
    spyRegistrarAuditoria();
    const res = await SolicitudesService.priorizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true, posicion: 3 });
  });

  it('should_devolver_error_de_bd_al_actualizar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo()), fila([]), errorResult('boom')];
    const res = await SolicitudesService.priorizarSolicitud('s-1', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/código de soporte/);
    expect(res.error).not.toContain('boom');
  });
});

describe('SolicitudesService.reordenarCola', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_rechazar_orden_vacio', async () => {
    const res = await SolicitudesService.reordenarCola(1, [], USUARIO_ID);
    expect(res).toEqual({ success: false, error: 'El orden de la cola no puede estar vacío.' });
  });

  it('should_rechazar_orden_con_duplicados', async () => {
    const res = await SolicitudesService.reordenarCola(1, ['a', 'a'], USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('El orden de la cola contiene elementos duplicados.');
  });

  it('should_rechazar_si_faltan_solicitudes', async () => {
    admin.results.solicitud = [fila([{ id: 'a', estado: 'priorizada' }])];
    const res = await SolicitudesService.reordenarCola(1, ['a', 'b'], USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('Algunas solicitudes del orden no existen.');
  });

  it('should_rechazar_solicitudes_no_priorizadas', async () => {
    admin.results.solicitud = [
      fila([
        { id: 'a', estado: 'pendiente' },
        { id: 'b', estado: 'priorizada' },
      ]),
    ];
    const res = await SolicitudesService.reordenarCola(1, ['a', 'b'], USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('Solo solicitudes priorizadas pueden reordenarse en la cola.');
  });

  it('should_reescribir_cola_y_auditar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila([
        { id: 'a', estado: 'priorizada', sucursal: 1 },
        { id: 'b', estado: 'priorizada', sucursal: 1 },
      ]),
      fila([
        { id: 'a', posicion_prioridad: 1 },
        { id: 'b', posicion_prioridad: 2 },
      ]),
      fila(null),
      fila(null),
      fila(null),
    ];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.reordenarCola(1, ['b', 'a'], USUARIO_ID);
    expect(res).toEqual({ success: true });
    // Brecha 018: un registro por solicitud movida, con entidad_id uuid válido.
    expect(auditoria).toHaveBeenCalledWith(
      USUARIO_ID, 'solicitud', 'b', 'reorden_cola', { posicion_prioridad: 2 }, { posicion_prioridad: 1, sucursal: 1 }
    );
    expect(auditoria).toHaveBeenCalledWith(
      USUARIO_ID, 'solicitud', 'a', 'reorden_cola', { posicion_prioridad: 1 }, { posicion_prioridad: 2, sucursal: 1 }
    );
    expect(auditoria).not.toHaveBeenCalledWith(
      expect.anything(), 'solicitud_cola', expect.anything(), expect.anything(), expect.anything(), expect.anything()
    );
  });

  it('should_rechazar_ids_de_otra_sucursal', async () => {
    admin.results.solicitud = [
      fila([
        { id: 'a', estado: 'priorizada', sucursal: 1 },
        { id: 'x', estado: 'priorizada', sucursal: 2 },
      ]),
    ];
    const res = await SolicitudesService.reordenarCola(1, ['x', 'a'], USUARIO_ID);
    expect(res).toEqual({
      success: false,
      error: 'Solo puedes reordenar solicitudes de la cola de esta sucursal.',
    });
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'update')).toBe(false);
  });

  it('should_rechazar_orden_que_no_coincide_con_la_cola_actual', async () => {
    admin.results.solicitud = [
      fila([{ id: 'a', estado: 'priorizada', sucursal: 1 }]),
      fila([
        { id: 'a', posicion_prioridad: 1 },
        { id: 'b', posicion_prioridad: 2 },
      ]),
    ];
    const res = await SolicitudesService.reordenarCola(1, ['a'], USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/La cola cambió/);
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'update')).toBe(false);
  });
});

describe('SolicitudesService.priorizarEnPosicion', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_rechazar_posicion_invalida', async () => {
    const res = await SolicitudesService.priorizarEnPosicion('s-1', 0, USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('La posición debe ser un entero mayor o igual a 1.');
  });

  it('should_rechazar_solicitud_no_encontrada', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.priorizarEnPosicion('s-1', 1, USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_solicitud_no_priorizable', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'en_transito' }))];
    const res = await SolicitudesService.priorizarEnPosicion('s-1', 1, USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('Solo las solicitudes Pendientes o Aprobadas pueden priorizarse.');
  });

  it('should_rechazar_posicion_mas_alla_del_final', async () => {
    admin.results.solicitud = [
      fila(minimo({ sucursal: 1 })),
      fila([{ id: 'c', posicion_prioridad: 1 }]),
    ];
    const res = await SolicitudesService.priorizarEnPosicion('s-1', 3, USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('La posición máxima válida es 2.');
  });

  it('should_insertar_en_la_posicion_y_reescribir_la_cola', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ sucursal: 1 })),
      fila([
        { id: 'c1', posicion_prioridad: 1 },
        { id: 'c2', posicion_prioridad: 2 },
      ]),
      fila(null),
      fila(null),
      fila(null),
      fila(null),
      fila(null),
      fila(null),
    ];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.priorizarEnPosicion('s-1', 2, USUARIO_ID);
    expect(res).toEqual({ success: true, posicion: 2 });
    const updates = admin.callsTo('solicitud').filter((c) => c[0] === 'update');
    // Primero libera las posiciones que conservan solicitudes fuera de la cola.
    expect(updates[0]?.[1]).toEqual({ posicion_prioridad: null });
    expect(updates[1]?.[1]).toEqual({ estado: 'priorizada' });
  });

  it('should_revertir_el_estado_when_falla_la_reescritura_de_la_cola', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ estado: 'aprobada', sucursal: 1 })),
      fila([{ id: 'c1', posicion_prioridad: 1 }]),
      fila(null), // liberar posiciones ajenas
      fila(null), // estado → priorizada
      errorResult('duplicate key value violates unique constraint'), // reescritura
    ];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.priorizarEnPosicion('s-1', 1, USUARIO_ID);

    expect(res.success).toBe(false);
    const updates = admin.callsTo('solicitud').filter((c) => c[0] === 'update');
    expect(updates).toContainEqual(['update', { estado: 'aprobada', posicion_prioridad: null }]);
    expect(auditoria).not.toHaveBeenCalled();
  });
});

describe('SolicitudesService.sacarDeCola', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.sacarDeCola('s-1', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_solicitud_no_priorizada', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente' }))];
    const res = await SolicitudesService.sacarDeCola('s-1', USUARIO_ID);
    expect(res.error).toBe('Solo las solicitudes priorizadas pueden salir de la cola.');
  });

  it('should_sacar_de_la_cola_y_auditar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ estado: 'priorizada', posicion_prioridad: 2, sucursal: 1 })),
      fila(null),
      fila(null),
      fila([]),
    ];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.sacarDeCola('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').filter((c) => c[0] === 'update');
    expect(update[0]?.[1]).toEqual({ estado: 'aprobada', posicion_prioridad: null });
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_devolver_error_de_bd_al_actualizar', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'priorizada' })), errorResult('boom')];
    const res = await SolicitudesService.sacarDeCola('s-1', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/código de soporte/);
    expect(res.error).not.toContain('boom');
  });
});

describe('SolicitudesService.getColaPriorizada', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_cola_mapeada', async () => {
    admin.results.solicitud = [
      fila([
        { id: 'a', posicion_prioridad: 2 },
        { id: 'b', posicion_prioridad: 5 },
      ]),
    ];
    const res = await SolicitudesService.getColaPriorizada(1);
    expect(res).toEqual([
      { id: 'a', posicion_prioridad: 2 },
      { id: 'b', posicion_prioridad: 5 },
    ]);
    expect(admin.callsTo('solicitud')).toContainEqual(['eq', 'estado', 'priorizada']);
  });

  it('should_devolver_vacio_con_error', async () => {
    admin.results.solicitud = [errorResult('boom')];
    const res = await SolicitudesService.getColaPriorizada(1);
    expect(res).toEqual([]);
  });
});

describe('SolicitudesService.cancelarSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.cancelarSolicitud('s-1', 'motivo', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_estado_post_despacho', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'en_transito' }))];
    const res = await SolicitudesService.cancelarSolicitud('s-1', 'motivo', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('No se puede cancelar una solicitud en estado "en_transito".');
  });

  it('should_cancelar_sin_posicion_y_auditar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo()), fila(null)];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.cancelarSolicitud('s-1', '  cambio de planes  ', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toEqual({ estado: 'cancelada', motivo_cancelacion: 'cambio de planes', posicion_prioridad: null });
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_renumerar_cola_al_cancelar_con_posicion', async () => {
    admin.results.solicitud = [
      fila(minimo({ posicion_prioridad: 3, sucursal: 1 })),
      fila(null),
      fila(null),
      fila([]),
    ];
    spyRegistrarAuditoria();
    const res = await SolicitudesService.cancelarSolicitud('s-1', 'cambio de planes', USUARIO_ID);
    expect(res).toEqual({ success: true });
  });
});

describe('SolicitudesService.eliminarSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.eliminarSolicitud('s-1');
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_estado_post_despacho', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' }))];
    const res = await SolicitudesService.eliminarSolicitud('s-1');
    expect(res.success).toBe(false);
    expect(res.error).toBe('Solo se pueden eliminar solicitudes pre-despacho.');
  });

  it('should_eliminar_y_borrar_de_la_base', async () => {
    admin.results.solicitud = [fila(minimo()), fila(null)];
    const res = await SolicitudesService.eliminarSolicitud('s-1');
    expect(res).toEqual({ success: true });
    expect(admin.callsTo('solicitud')).toContainEqual(['eq', 'id', 's-1']);
  });

  it('should_devolver_error_de_bd_al_eliminar', async () => {
    admin.results.solicitud = [fila(minimo()), errorResult('boom')];
    const res = await SolicitudesService.eliminarSolicitud('s-1');
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/código de soporte/);
    expect(res.error).not.toContain('boom');
  });
});

describe('SolicitudesService.aprobarSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_rechazar_fecha_vacia', async () => {
    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, '   ');
    expect(res.error).toBe('Debes indicar la fecha límite de entrega propuesta para aprobar la solicitud.');
  });

  it('should_rechazar_fecha_invalida', async () => {
    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, 'no-es-fecha');
    expect(res.error).toBe('La fecha límite de entrega propuesta no es válida.');
  });

  it('should_rechazar_fecha_anterior_a_hoy', async () => {
    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, '2000-01-01');
    expect(res.error).toBe('La fecha límite de entrega propuesta no puede ser anterior al día de hoy.');
  });

  it('should_rechazar_estado_no_pendiente', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'aprobada' }))];
    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, '2099-01-01');
    expect(res.error).toBe('Solo se pueden aprobar solicitudes pendientes de aprobación.');
  });

  it('should_reject_approval_when_a_vehicle_has_no_origin_branch', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente_aprobacion' }))];
    admin.results.solicitud_vehiculo = [fila([{ vehiculo_id: 'v-1' }])];
    admin.results.vehiculo = [fila([{ id: 'v-1', chasis: '151135ELIMINARVIT', ubicacion: null }])];

    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, '2099-01-01');

    expect(res.success).toBe(false);
    expect(res.error).toContain('151135ELIMINARVIT');
    expect(res.error).toContain('rechaza la solicitud');
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'update')).toBe(false);
  });

  it('should_aprobar_y_guardar_fechas', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente_aprobacion' })), fila(null)];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, ' 2099-01-01 ');
    expect(res).toEqual({ success: true, sinTraslado: false });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toMatchObject({ estado: 'aprobada', fecha_limite: '2099-01-01' });
    // El servicio registra la fecha de confirmación explícitamente (no depende
    // solo del trigger `tr_registrar_fechas_flujo`).
    expect((update?.[1] as { fecha_confirmacion?: unknown }).fecha_confirmacion).toEqual(
      expect.any(String)
    );
    expect(auditoria).toHaveBeenCalled();
  });
});

describe('SolicitudesService.rechazarSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_rechazar_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.rechazarSolicitud('s-1', 'motivo suficiente', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_motivo_corto', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente_aprobacion' }))];
    const res = await SolicitudesService.rechazarSolicitud('s-1', 'no', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('El motivo de rechazo debe tener al menos 5 caracteres.');
  });

  it('should_rechazar_solo_pendientes', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'entregada' }))];
    const res = await SolicitudesService.rechazarSolicitud('s-1', 'motivo suficiente', USUARIO_ID);
    expect(res.error).toBe('Solo se pueden rechazar solicitudes pendientes de aprobación.');
  });

  it('should_cambiar_estado_y_guardar_observacion', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente_aprobacion' })), fila(null)];
    admin.results.observacion = [fila(null)];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.rechazarSolicitud('s-1', ' no cumple requisitos ', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toEqual({ estado: 'rechazada', motivo_cancelacion: 'no cumple requisitos' });
    const obs = admin.callsTo('observacion').find((c) => c[0] === 'insert');
    expect(obs?.[1]).toEqual({
      solicitud_id: 's-1',
      usuario_id: USUARIO_ID,
      observacion: '[RECHAZO] no cumple requisitos',
    });
    expect(auditoria).toHaveBeenCalled();
  });
});

describe('SolicitudesService.agregarObservacion', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_rechazar_observacion_vacia', async () => {
    const res = await SolicitudesService.agregarObservacion('s-1', USUARIO_ID, '   ');
    expect(res.error).toBe('La observación no puede estar vacía.');
  });

  it('should_insertar_observacion', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'aprobada' }))];
    admin.results.observacion = [fila(null)];
    const res = await SolicitudesService.agregarObservacion('s-1', USUARIO_ID, '  cliente pidió llamado ');
    expect(res).toEqual({ success: true });
    const insert = admin.callsTo('observacion').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toEqual({ solicitud_id: 's-1', usuario_id: USUARIO_ID, observacion: 'cliente pidió llamado' });
  });

  it('should_rechazar_observacion_cuando_la_solicitud_fue_rechazada_o_cancelada', async () => {
    for (const estado of ['rechazada', 'cancelada'] as const) {
      admin.reset();
      admin.results.solicitud = [fila(minimo({ estado }))];
      const res = await SolicitudesService.agregarObservacion('s-1', USUARIO_ID, 'apelo el rechazo');
      expect(res).toEqual({ success: false, error: MENSAJE_SOLICITUD_CERRADA });
      expect(admin.callsTo('observacion')).toHaveLength(0);
    }
  });

  it('should_rechazar_observacion_cuando_la_solicitud_no_existe', async () => {
    admin.results.solicitud = [fila(null)];
    const res = await SolicitudesService.agregarObservacion('s-x', USUARIO_ID, 'hola');
    expect(res).toEqual({ success: false, error: 'Solicitud no encontrada.' });
  });

  it('should_devolver_error_de_bd', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'aprobada' }))];
    admin.results.observacion = [errorResult('boom')];
    const res = await SolicitudesService.agregarObservacion('s-1', USUARIO_ID, 'ok');
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/código de soporte/);
    expect(res.error).not.toContain('boom');
  });
});

describe('SolicitudesService.getObservaciones', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_mapear_con_nombre_de_usuario', async () => {
    admin.results.observacion = [
      fila([
        {
          id: 'o-1',
          solicitud_id: 's-1',
          usuario_id: 'u-1',
          observacion: 'ok',
          created_at: '2026-01-01T10:00:00Z',
          usuario: { nombre: 'Ana', apellido: 'Pérez' },
        },
      ]),
    ];
    const res = await SolicitudesService.getObservaciones('s-1');
    expect(res[0]).toMatchObject({ id: 'o-1', observacion: 'ok', usuario_nombre: 'Ana Pérez' });
  });

  it('should_devolver_vacio_con_error', async () => {
    admin.results.observacion = [errorResult('boom')];
    const res = await SolicitudesService.getObservaciones('s-1');
    expect(res).toEqual([]);
  });
});

describe('SolicitudesService.getAuditoria', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_mapear_entradas_con_usuario', async () => {
    admin.results.auditoria = [
      fila([
        {
          id: 'a-1',
          usuario_id: 'u-1',
          entidad: 'solicitud',
          entidad_id: 's-1',
          accion: 'aprobacion',
          valor_anterior: { estado: 'pendiente_aprobacion' },
          valor_nuevo: { estado: 'aprobada' },
          created_at: '2026-01-01T10:00:00Z',
          usuario: { nombre: 'Ana', apellido: 'Pérez' },
        },
      ]),
    ];
    const res = await SolicitudesService.getAuditoria('s-1');
    expect(res[0]).toMatchObject({ id: 'a-1', accion: 'aprobacion', usuario_nombre: 'Ana Pérez' });
    expect(res[0].valor_anterior).toEqual({ estado: 'pendiente_aprobacion' });
  });

  it('should_devolver_vacio_con_error', async () => {
    admin.results.auditoria = [errorResult('boom')];
    const res = await SolicitudesService.getAuditoria('s-1');
    expect(res).toEqual([]);
  });
});

describe('SolicitudesService.subirDocumentos', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_rechazar_sin_archivos', async () => {
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, []);
    expect(res).toEqual({ success: false, error: 'No se seleccionaron archivos.' });
  });

  it('should_rechazar_si_la_solicitud_no_existe', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo()]);
    expect(res).toEqual({ success: false, error: 'La solicitud no existe.' });
  });

  it('should_rechazar_archivo_vacio', async () => {
    admin.results.solicitud = [fila(minimo())];
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo({ tamano: 0 })]);
    expect(res.error).toBe('El archivo "documento.pdf" está vacío.');
  });

  it('should_rechazar_archivo_demasiado_grande', async () => {
    admin.results.solicitud = [fila(minimo())];
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo({ tamano: 11 * 1024 * 1024 })]);
    expect(res.error).toBe('El archivo "documento.pdf" supera el máximo de 10 MB.');
  });

  it('should_rechazar_mime_no_permitido', async () => {
    admin.results.solicitud = [fila(minimo())];
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo({ tipo: 'image/gif' })]);
    expect(res.error).toBe('El tipo del archivo "documento.pdf" no está permitido.');
  });

  it('should_rechazar_cuando_el_contenido_no_coincide_con_el_tipo', async () => {
    admin.results.solicitud = [fila(minimo())];
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]).buffer;
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo({ buffer: exe })]);
    expect(res.error).toBe('El contenido del archivo "documento.pdf" no corresponde a su tipo.');
    expect(admin.callsTo(BUCKET)).toHaveLength(0);
  });

  it('should_rechazar_cuando_la_extension_no_coincide_con_el_tipo', async () => {
    admin.results.solicitud = [fila(minimo())];
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo({ nombre: 'virus.exe' })]);
    expect(res.error).toBe('La extensión del archivo "virus.exe" no corresponde a su tipo.');
  });

  it('should_rechazar_documentos_cuando_la_solicitud_fue_rechazada', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'rechazada' }))];
    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo()]);
    expect(res).toEqual({ success: false, error: MENSAJE_SOLICITUD_CERRADA });
    expect(admin.callsTo(BUCKET)).toHaveLength(0);
  });

  it('should_subir_e_insertar_registro', async () => {
    admin.results.solicitud = [fila(minimo())];
    admin.results[BUCKET] = [fila(null)];
    admin.results.solicitud_documento = [fila(null)];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo()]);
    expect(res).toEqual({ success: true, subidos: 1 });

    const uploads = admin.callsTo(BUCKET);
    expect(uploads[0][0]).toBe('upload');
    const ruta = uploads[0][1] as string;
    expect(ruta.startsWith('s-1/')).toBe(true);
    expect(ruta.endsWith('-documento.pdf')).toBe(true);
    expect(uploads[0][3]).toEqual({ contentType: 'application/pdf', upsert: false });

    const insert = admin.callsTo('solicitud_documento').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toMatchObject({
      solicitud_id: 's-1',
      nombre_archivo: 'documento.pdf',
      tipo_mime: 'application/pdf',
      tamano_bytes: 1024,
      subido_por: USUARIO_ID,
      ruta_storage: ruta,
    });
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_remover_envios_parciales_si_un_insert_falla', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo())];
    admin.results[BUCKET] = [fila(null), errorResult('storage caído')];
    admin.results.solicitud_documento = [errorResult('viola unique')];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.subirDocumentos('s-1', USUARIO_ID, [archivo()]);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/^Error al subir los documentos/);

    const remove = admin.callsTo(BUCKET).find((c) => c[0] === 'remove');
    expect(remove).toBeDefined();
    const ruta = admin.callsTo(BUCKET)[0][1];
    expect(remove?.[1]).toEqual([ruta]);
  });
});

describe('SolicitudesService.getDocumentos', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_mapear_documentos_con_subido_por', async () => {
    admin.results.solicitud_documento = [
      fila([
        {
          id: 'd-1',
          solicitud_id: 's-1',
          nombre_archivo: 'doc.pdf',
          tipo_mime: 'application/pdf',
          tamano_bytes: 100,
          ruta_storage: 's/1/doc.pdf',
          subido_por: 'u-1',
          created_at: '2026-01-01T10:00:00Z',
          usuario: { nombre: 'Ana', apellido: 'Pérez' },
        },
      ]),
    ];
    const res = await SolicitudesService.getDocumentos('s-1');
    expect(res[0]).toMatchObject({ id: 'd-1', nombre_archivo: 'doc.pdf', subido_por_nombre: 'Ana Pérez' });
  });

  it('should_devolver_vacio_con_error', async () => {
    admin.results.solicitud_documento = [errorResult('boom')];
    const res = await SolicitudesService.getDocumentos('s-1');
    expect(res).toEqual([]);
  });
});

describe('SolicitudesService.eliminarDocumento', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_existe', async () => {
    admin.results.solicitud_documento = [errorResult('no existe')];
    const res = await SolicitudesService.eliminarDocumento('d-1', USUARIO_ID, 'ejecutivo');
    expect(res).toEqual({ success: false, error: 'El documento no existe.' });
  });

  it('should_denegar_sin_permisos', async () => {
    admin.results.solicitud_documento = [
      fila({ id: 'd-1', solicitud_id: 's-1', ruta_storage: 'r', nombre_archivo: 'doc.pdf', subido_por: 'otro' }),
    ];
    const res = await SolicitudesService.eliminarDocumento('d-1', USUARIO_ID, 'ejecutivo');
    expect(res.success).toBe(false);
    expect(res.error).toBe('No tienes permisos para eliminar este documento.');
    expect(admin.callsTo(BUCKET)).toHaveLength(0);
  });

  it('should_permitir_eliminar_al_propietario', async () => {
    admin.results.solicitud_documento = [
      fila({ id: 'd-1', solicitud_id: 's-1', ruta_storage: 'r', nombre_archivo: 'doc.pdf', subido_por: USUARIO_ID }),
      fila(null),
    ];
    admin.results[BUCKET] = [fila(null)];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.eliminarDocumento('d-1', USUARIO_ID, 'ejecutivo');
    expect(res).toEqual({ success: true });
    expect(admin.callsTo(BUCKET)).toContainEqual(['remove', ['r']]);
    expect(admin.callsTo('solicitud_documento')).toContainEqual(['delete']);
  });

  it('should_eliminar_como_administrador', async () => {
    admin.results.solicitud_documento = [
      fila({ id: 'd-1', solicitud_id: 's-1', ruta_storage: 'r', nombre_archivo: 'doc.pdf', subido_por: 'otro' }),
      fila(null),
    ];
    admin.results[BUCKET] = [fila(null)];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.eliminarDocumento('d-1', USUARIO_ID, 'administrador');
    expect(res).toEqual({ success: true });
  });
});

describe('SolicitudesService.getURLDescarga', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_existe', async () => {
    admin.results.solicitud_documento = [errorResult('no existe')];
    const res = await SolicitudesService.getURLDescarga('d-1');
    expect(res).toEqual({ success: false, error: 'El documento no existe.' });
  });

  it('should_generar_url_firmada', async () => {
    admin.results.solicitud_documento = [fila({ ruta_storage: 'ruta/1', nombre_archivo: 'contrato.pdf' })];
    admin.results[BUCKET] = [fila({ signedUrl: 'https://cdn/archivo.pdf' })];
    const res = await SolicitudesService.getURLDescarga('d-1');
    expect(res).toEqual({ success: true, url: 'https://cdn/archivo.pdf' });
    expect(admin.callsTo(BUCKET)).toContainEqual(['createSignedUrl', 'ruta/1', 300, { download: 'contrato.pdf' }]);
  });

  it('should_devolver_error_si_falla_la_firma', async () => {
    admin.results.solicitud_documento = [fila({ ruta_storage: 'ruta/1' })];
    admin.results[BUCKET] = [errorResult('no firmado')];
    const res = await SolicitudesService.getURLDescarga('d-1');
    expect(res.success).toBe(false);
    expect(res.error).toBe('No se pudo generar el enlace de descarga.');
  });
});

describe('SolicitudesService.getURLsVistaPrevia (QA #52)', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  it('should_sign_only_images_and_pdf_inline_in_one_call', async () => {
    admin.results.solicitud_documento = [
      fila([
        { id: 'd-img', ruta_storage: 's/1.png', tipo_mime: 'image/png' },
        { id: 'd-pdf', ruta_storage: 's/2.pdf', tipo_mime: 'application/pdf' },
        { id: 'd-xls', ruta_storage: 's/3.xlsx', tipo_mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      ]),
    ];
    admin.results[BUCKET] = [
      fila([
        { path: 's/1.png', signedUrl: 'https://cdn/1', error: null },
        { path: 's/2.pdf', signedUrl: 'https://cdn/2', error: null },
      ]),
    ];

    const res = await SolicitudesService.getURLsVistaPrevia('s-1');

    expect(res).toEqual({ 'd-img': 'https://cdn/1', 'd-pdf': 'https://cdn/2' });
    expect(admin.callsTo(BUCKET)).toContainEqual(['createSignedUrls', ['s/1.png', 's/2.pdf'], 600]);
  });

  it('should_return_empty_without_signing_when_there_is_nothing_to_preview', async () => {
    admin.results.solicitud_documento = [fila([{ id: 'd-xls', ruta_storage: 's/3.xls', tipo_mime: 'application/vnd.ms-excel' }])];
    expect(await SolicitudesService.getURLsVistaPrevia('s-1')).toEqual({});
    expect(admin.callsTo(BUCKET)).toEqual([]);
  });

  it('should_return_empty_when_signing_fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_documento = [fila([{ id: 'd-img', ruta_storage: 's/1.png', tipo_mime: 'image/png' }])];
    admin.results[BUCKET] = [errorResult('no firmado')];
    expect(await SolicitudesService.getURLsVistaPrevia('s-1')).toEqual({});
  });
});

describe('SolicitudesService.registrarAuditoriaMasiva', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_insert_all_rows_in_a_single_call', async () => {
    admin.results.auditoria = [fila(null)];
    await SolicitudesService.registrarAuditoriaMasiva([
      { usuarioId: 'u-1', entidad: 'vehiculo', entidadId: 'v1', accion: 'cambio_ubicacion', anterior: { ubicacion: 1 }, nuevo: { ubicacion: 2 } },
      { usuarioId: 'u-1', entidad: 'vehiculo', entidadId: 'v2', accion: 'cambio_ubicacion' },
    ]);
    const inserts = admin.callsTo('auditoria').filter((c) => c[0] === 'insert');
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1]).toEqual([
      { usuario_id: 'u-1', entidad: 'vehiculo', entidad_id: 'v1', accion: 'cambio_ubicacion', valor_anterior: { ubicacion: 1 }, valor_nuevo: { ubicacion: 2 } },
      { usuario_id: 'u-1', entidad: 'vehiculo', entidad_id: 'v2', accion: 'cambio_ubicacion', valor_anterior: null, valor_nuevo: null },
    ]);
  });

  it('should_not_query_when_there_are_no_rows', async () => {
    await SolicitudesService.registrarAuditoriaMasiva([]);
    expect(admin.callsTo('auditoria')).toHaveLength(0);
  });

  it('should_not_throw_when_insert_fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.auditoria = [{ data: null, error: { message: 'boom' } }];
    await expect(
      SolicitudesService.registrarAuditoriaMasiva([{ usuarioId: 'u', entidad: 'vehiculo', entidadId: 'v', accion: 'x' }])
    ).resolves.toBeUndefined();
  });
});

describe('SolicitudesService.registrarAuditoria', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_insertar_entrada_con_valores', async () => {
    admin.results.auditoria = [fila(null)];
    await SolicitudesService.registrarAuditoria(
      'u-1',
      'solicitud',
      's-1',
      'CAMBIO_ESTADO',
      { estado: 'pendiente' },
      { estado: 'aprobada' }
    );
    const insert = admin.callsTo('auditoria').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toEqual({
      usuario_id: 'u-1',
      entidad: 'solicitud',
      entidad_id: 's-1',
      accion: 'CAMBIO_ESTADO',
      valor_anterior: { estado: 'pendiente' },
      valor_nuevo: { estado: 'aprobada' },
    });
  });

  it('should_guardar_null_sin_valores_previos', async () => {
    admin.results.auditoria = [fila(null)];
    await SolicitudesService.registrarAuditoria('u-1', 'solicitud', 's-1', 'prueba');
    const insert = admin.callsTo('auditoria').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toMatchObject({ valor_anterior: null, valor_nuevo: null });
  });

  it('should_no_lanzar_con_error_de_bd', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.auditoria = [errorResult('boom')];
    await expect(SolicitudesService.registrarAuditoria('u-1', 'solicitud', 's-1', 'prueba')).resolves.toBeUndefined();
  });
});

describe('SolicitudesService.getEjecutivosPorSucursal', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_filtrar_por_sucursal', async () => {
    admin.results.usuario = [fila([{ id: 'u-1', nombre: 'Ana', apellido: 'Pérez' }])];
    const res = await SolicitudesService.getEjecutivosPorSucursal(3);
    expect(res).toEqual([{ id: 'u-1', nombre: 'Ana', apellido: 'Pérez' }]);
    expect(admin.callsTo('usuario')).toContainEqual(['eq', 'sucursal_id', 3]);
  });

  it('should_no_filtrar_por_sucursal_si_es_null', async () => {
    admin.results.usuario = [fila([{ id: 'u-1', nombre: 'Ana', apellido: 'Pérez' }])];
    const res = await SolicitudesService.getEjecutivosPorSucursal(null);
    expect(res).toHaveLength(1);
    expect(admin.callsTo('usuario').some((c) => c[0] === 'eq' && c[1] === 'sucursal_id')).toBe(false);
  });

  it('should_devolver_vacio_con_error', async () => {
    admin.results.usuario = [errorResult('boom')];
    const res = await SolicitudesService.getEjecutivosPorSucursal(3);
    expect(res).toEqual([]);
  });
});

describe('SolicitudesService.validarEjecutivoDelegable', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Ejecutivo por defecto: rol correcto, activo y de la sucursal 3. */
  function ejecutivo(overrides: Record<string, unknown> = {}) {
    return fila({ id: 'e-1', rol: 'ejecutivo', activo: true, sucursal_id: 3, ...overrides });
  }

  it('should_devolver_null_when_ejecutivo_es_delegable', async () => {
    admin.results.usuario = [ejecutivo()];
    const res = await SolicitudesService.validarEjecutivoDelegable('e-1', 3);
    expect(res).toBeNull();
    expect(admin.callsTo('usuario')).toContainEqual(['eq', 'id', 'e-1']);
  });

  it('should_rechazar_when_el_ejecutivo_no_existe', async () => {
    admin.results.usuario = [fila(null)];
    const res = await SolicitudesService.validarEjecutivoDelegable('fantasma', 3);
    expect(res).toBe('El ejecutivo seleccionado no existe.');
  });

  it('should_rechazar_when_el_rol_no_es_ejecutivo', async () => {
    admin.results.usuario = [ejecutivo({ rol: 'logistica' })];
    const res = await SolicitudesService.validarEjecutivoDelegable('e-1', 3);
    expect(res).toMatch(/rol Ejecutivo/);
  });

  it('should_rechazar_when_el_ejecutivo_esta_inactivo', async () => {
    admin.results.usuario = [ejecutivo({ activo: false })];
    const res = await SolicitudesService.validarEjecutivoDelegable('e-1', 3);
    expect(res).toBe('El ejecutivo seleccionado está inactivo.');
  });

  it('should_rechazar_when_el_ejecutivo_es_de_otra_sucursal', async () => {
    admin.results.usuario = [ejecutivo({ sucursal_id: 9 })];
    const res = await SolicitudesService.validarEjecutivoDelegable('e-1', 3);
    expect(res).toMatch(/sucursal de origen/);
  });

  it('should_rechazar_when_el_ejecutivo_no_tiene_sucursal', async () => {
    admin.results.usuario = [ejecutivo({ sucursal_id: null })];
    const res = await SolicitudesService.validarEjecutivoDelegable('e-1', 3);
    expect(res).toMatch(/sucursal de origen/);
  });

  it('should_devolver_error_cuando_falla_la_consulta', async () => {
    admin.results.usuario = [errorResult('boom')];
    const res = await SolicitudesService.validarEjecutivoDelegable('e-1', 3);
    expect(res).toBe('No se pudo verificar el ejecutivo seleccionado.');
  });
});

describe('SolicitudesService.errorVehiculoOcupado', () => {
  const cliente = admin as unknown as Parameters<typeof SolicitudesService.errorVehiculoOcupado>[0];

  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  it('should_return_null_when_vehicle_is_free', async () => {
    admin.results.solicitud_vehiculo = [fila([])];
    admin.results.traslado_interno_vehiculo = [fila([])];
    expect(await SolicitudesService.errorVehiculoOcupado(cliente, 'v-1')).toBeNull();
    expect(admin.callsTo('solicitud_vehiculo')).toContainEqual(['in', 'solicitud.estado', [...ESTADOS_BLOQUEAN_VEHICULO]]);
  });

  it('should_reject_when_vehicle_is_in_another_active_request', async () => {
    admin.results.solicitud_vehiculo = [fila([{ id: 'x-1' }])];
    expect(await SolicitudesService.errorVehiculoOcupado(cliente, 'v-1')).toBe('Ese vehículo ya está reservado en otra solicitud activa.');
  });

  it('should_reject_when_vehicle_is_in_an_active_internal_transfer', async () => {
    admin.results.solicitud_vehiculo = [fila([])];
    admin.results.traslado_interno_vehiculo = [fila([{ id: 'x-1', traslado: { id: 't-1', numero: 15 } }])];
    expect(await SolicitudesService.errorVehiculoOcupado(cliente, 'v-1')).toContain('traslado interno T-15');
  });

  it('should_return_error_when_query_fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.traslado_interno_vehiculo = [errorResult('boom')];
    const error = await SolicitudesService.errorVehiculoOcupado(cliente, 'v-1');
    expect(error).toBeTruthy();
    expect(error).not.toContain('boom');
  });
});

describe('SolicitudesService.cambiarVehiculo', () => {
  const reserva = { id: 'sv-1', solicitud_id: 's-1', vehiculo_id: 'v-1', sucursal_origen: 102, vehiculo: { chasis: 'CH-1' } };

  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
    vi.spyOn(SolicitudesService, 'validarVehiculosConUbicacion').mockResolvedValue(null);
    vi.spyOn(SolicitudesService, 'errorVehiculoOcupado').mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const actualizo = () => admin.callsTo('solicitud_vehiculo').some((c) => c[0] === 'update');

  it('should_replace_vehicle_and_origin_and_audit_when_request_is_assigned', async () => {
    admin.results.solicitud_vehiculo = [fila(reserva), fila([{ id: 'sv-1' }])];
    admin.results.solicitud = [fila(minimo({ estado: 'asignada', tipo_solicitud: 'venta', sucursal_destino: 101 }))];
    admin.results.vehiculo = [fila({ ubicacion: 103, chasis: 'CH-9' })];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID);

    expect(res).toEqual({ success: true, solicitudId: 's-1', detalle: 'Cambio de vehículo: CH-1 por CH-9.' });
    expect(admin.callsTo('solicitud_vehiculo')).toContainEqual([
      'update',
      { vehiculo_id: 'v-9', sucursal_origen: 103, numero_guia: null },
    ]);
    expect(auditoria).toHaveBeenCalledWith(
      USUARIO_ID, 'solicitud', 's-1', 'cambio_vehiculo',
      { vehiculo_id: 'v-1', sucursal_origen: 102 },
      { vehiculo_id: 'v-9', sucursal_origen: 103 }
    );
  });

  it('should_reject_missing_reservation_scheduled_request_or_same_vehicle', async () => {
    admin.results.solicitud_vehiculo = [{ data: null, error: null }, fila(reserva), fila(reserva)];
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' })), fila(minimo({ estado: 'aprobada' }))];
    expect((await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID)).error).toBe('Reserva no encontrada.');
    expect((await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID)).error).toContain('antes de programar');
    expect((await SolicitudesService.cambiarVehiculo('sv-1', 'v-1', USUARIO_ID)).error).toContain('ya es el de la solicitud');
    expect(actualizo()).toBe(false);
  });

  it('should_reject_when_new_vehicle_is_busy', async () => {
    vi.mocked(SolicitudesService.errorVehiculoOcupado).mockResolvedValue('ocupado');
    admin.results.solicitud_vehiculo = [fila(reserva)];
    admin.results.solicitud = [fila(minimo({ estado: 'aprobada' }))];
    expect(await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID)).toEqual({ success: false, error: 'ocupado' });
    expect(actualizo()).toBe(false);
  });

  it('should_reject_when_vehicle_does_not_match_the_request_kind', async () => {
    admin.results.solicitud_vehiculo = [fila(reserva)];
    admin.results.solicitud = [fila(minimo({ estado: 'aprobada', tipo_solicitud: 'venta', sucursal_destino: 101, sin_traslado: true }))];
    admin.results.vehiculo = [fila({ ubicacion: 103 })];
    expect((await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID)).error).toContain('no requiere traslado');
    expect(actualizo()).toBe(false);
  });

  it('should_reject_only_when_the_deadline_stops_being_enough_for_the_new_vehicle', async () => {
    const solicitud = minimo({ estado: 'aprobada', tipo_solicitud: 'venta', sucursal_destino: 101, fecha_limite: '2026-12-18T00:00:00Z' });
    const plazo = vi.spyOn(SolicitudesService, 'errorPlazoDesdeOrigenes');
    spyRegistrarAuditoria();

    plazo.mockResolvedValueOnce('no alcanza').mockResolvedValueOnce(null);
    admin.results.solicitud_vehiculo = [fila(reserva), fila(reserva), fila([{ id: 'sv-1' }])];
    admin.results.solicitud = [fila(solicitud), fila(solicitud)];
    admin.results.vehiculo = [fila({ ubicacion: 103 }), fila({ ubicacion: 103 })];
    expect(await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID)).toEqual({ success: false, error: 'no alcanza' });
    expect(plazo).toHaveBeenCalledWith(expect.anything(), '2026-12-18', [103], 101);

    // Tampoco alcanzaba para el anterior: el cambio no empeora nada.
    plazo.mockResolvedValueOnce('no alcanza').mockResolvedValueOnce('no alcanza');
    expect(await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID)).toMatchObject({ success: true });
  });

  it('should_report_conflict_when_another_user_changed_the_vehicle', async () => {
    admin.results.solicitud_vehiculo = [fila(reserva), fila([])];
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente_aprobacion', tipo_solicitud: 'evento' }))];
    admin.results.vehiculo = [fila({ ubicacion: 103 })];
    expect((await SolicitudesService.cambiarVehiculo('sv-1', 'v-9', USUARIO_ID)).error).toContain('cambió de estado');
  });
});

describe('SolicitudesService.desasignarEncargado', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_return_assigned_request_to_the_end_of_the_queue', async () => {
    vi.spyOn(SolicitudesService, 'getColaPriorizada').mockResolvedValue([{ id: 'x', posicion_prioridad: 4 }]);
    admin.results.solicitud = [fila(minimo({ estado: 'asignada', logistica_id: 'log-1' })), fila([{ id: 's-1' }])];
    const auditoria = spyRegistrarAuditoria();

    expect(await SolicitudesService.desasignarEncargado('s-1', USUARIO_ID)).toEqual({ success: true });
    expect(admin.callsTo('solicitud')).toContainEqual([
      'update',
      { estado: 'priorizada', posicion_prioridad: 5, logistica_id: null },
    ]);
    expect(auditoria.mock.calls[0][3]).toBe('desasignacion_logistica');
  });

  it('should_reject_when_request_is_not_assigned_or_missing', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' })), { data: null, error: null }];
    expect((await SolicitudesService.desasignarEncargado('s-1', USUARIO_ID)).error).toContain('Solo las solicitudes Asignadas');
    expect((await SolicitudesService.desasignarEncargado('s-1', USUARIO_ID)).error).toBe('Solicitud no encontrada.');
  });
});

describe('SolicitudesService.calendarizarSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.calendarizarSolicitud('s-1', '2099-01-01', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_fecha_anterior', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'priorizada' }))];
    const res = await SolicitudesService.calendarizarSolicitud('s-1', '2000-01-01', USUARIO_ID);
    expect(res.error).toBe('La fecha de despacho no puede ser anterior al día de hoy.');
  });

  it('should_rechazar_estado_no_permitido', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente' }))];
    const res = await SolicitudesService.calendarizarSolicitud('s-1', '2099-01-01', USUARIO_ID);
    expect(res.error).toBe('Solo las solicitudes Priorizadas o Asignadas pueden calendarizarse.');
  });

  it('should_calendarizar_y_renumerar_cola', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ estado: 'priorizada', sucursal: 1, posicion_prioridad: 2 })),
      fila(null),
      fila(null),
      fila([]),
    ];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.calendarizarSolicitud('s-1', '2099-01-01', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').filter((c) => c[0] === 'update');
    expect(update[0]?.[1]).toMatchObject({
      estado: 'calendarizada',
      fecha_tentativa_despacho: '2099-01-01',
      logistica_id: USUARIO_ID,
      posicion_prioridad: null,
    });
    expect(update[0]?.[1]).not.toHaveProperty('transportista_id');
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_store_company_plate_and_driver_when_scheduling_with_a_truck', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo({ estado: 'priorizada', sucursal: 1 })), fila(null), fila(null), fila([])];
    admin.results.camion = [fila({ conductor_nombre: 'Pedro', activo: true, transportista_id: 'tr-1', empresa: { activo: true } })];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.calendarizarSolicitud('s-1', '2099-01-01', USUARIO_ID, 'logistica', { patente: 'abcd-12', conductorNombre: null });

    expect(res).toEqual({ success: true });
    expect(admin.callsTo('camion')).toContainEqual(['eq', 'patente', 'ABCD12']);
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toMatchObject({
      estado: 'calendarizada',
      transportista_id: 'tr-1',
      patente_camion: 'ABCD12',
      conductor_nombre: 'Pedro',
    });
    expect(auditoria.mock.calls[0][5]).toMatchObject({ transportista_id: 'tr-1', patente_camion: 'ABCD12' });
  });

  it('should_reject_scheduling_when_assigned_to_another_logistica', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'asignada', logistica_id: 'otro' }))];
    const res = await SolicitudesService.calendarizarSolicitud('s-1', '2099-01-01', USUARIO_ID, 'logistica');
    expect(res.error).toContain('asignada a otro usuario de Logística');
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'update')).toBe(false);
  });

  it('should_reject_scheduling_when_plate_is_not_registered', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'priorizada' }))];
    admin.results.camion = [fila(null)];

    const res = await SolicitudesService.calendarizarSolicitud('s-1', '2099-01-01', USUARIO_ID, 'logistica', { patente: 'ABCD12', conductorNombre: null });

    expect(res).toEqual({ success: false, error: 'La patente ABCD-12 no está registrada. Regístrala con su empresa de transporte.' });
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'update')).toBe(false);
  });
});

describe('SolicitudesService.asignarEncargadoLogistica', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_limpiar_posicion_y_renumerar_cola_when_se_asigna_desde_priorizada', async () => {
    admin.results.solicitud = [
      fila(minimo({ estado: 'priorizada', sucursal: 1, posicion_prioridad: 2 })),
      fila(null),
      fila(null),
      fila([]),
    ];
    admin.results.usuario = [fila({ id: 'lg-1', rol: 'logistica', activo: true })];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.asignarEncargadoLogistica('s-1', 'lg-1', USUARIO_ID);

    expect(res).toEqual({ success: true });
    const updates = admin.callsTo('solicitud').filter((c) => c[0] === 'update');
    expect(updates[0]?.[1]).toMatchObject({ estado: 'asignada', logistica_id: 'lg-1', posicion_prioridad: null });
    // La renumeración vuelve a escribir la cola de la sucursal.
    expect(updates.length).toBeGreaterThan(1);
    expect(auditoria).toHaveBeenCalledWith(
      USUARIO_ID,
      'solicitud',
      's-1',
      'asignacion_logistica',
      expect.objectContaining({ posicion_prioridad: 2 }),
      expect.objectContaining({ estado: 'asignada', posicion_prioridad: null })
    );
  });

  it('should_no_renumerar_cola_when_la_solicitud_no_estaba_en_la_cola', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'aprobada', posicion_prioridad: null })), fila(null)];
    admin.results.usuario = [fila({ id: 'lg-1', rol: 'logistica', activo: true })];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.asignarEncargadoLogistica('s-1', 'lg-1', USUARIO_ID);

    expect(res).toEqual({ success: true });
    const updates = admin.callsTo('solicitud').filter((c) => c[0] === 'update');
    expect(updates).toHaveLength(1);
    expect(updates[0]?.[1]).toMatchObject({ estado: 'asignada', posicion_prioridad: null });
  });

  it('should_rechazar_when_el_estado_no_es_asignable', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' }))];

    const res = await SolicitudesService.asignarEncargadoLogistica('s-1', 'lg-1', USUARIO_ID);

    expect(res.success).toBe(false);
    expect(admin.callsTo('solicitud').filter((c) => c[0] === 'update')).toHaveLength(0);
  });

  it('should_rechazar_when_el_responsable_no_es_de_logistica', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'priorizada', posicion_prioridad: 1 }))];
    admin.results.usuario = [fila({ id: 'ej-1', rol: 'ejecutivo', activo: true })];

    const res = await SolicitudesService.asignarEncargadoLogistica('s-1', 'ej-1', USUARIO_ID);

    expect(res.error).toBe('El usuario asignado debe tener el rol Logística.');
    expect(admin.callsTo('solicitud').filter((c) => c[0] === 'update')).toHaveLength(0);
  });
});

describe('SolicitudesService.descalendarizarSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.descalendarizarSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_estado_no_calendarizado', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'priorizada' }))];
    const res = await SolicitudesService.descalendarizarSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solo las solicitudes Calendarizadas pueden volver a priorizadas.');
  });

  it('should_volver_a_la_cola_al_final', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ estado: 'calendarizada', sucursal: 1 })),
      fila([{ id: 'c', posicion_prioridad: 1 }]),
      fila(null),
    ];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.descalendarizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toMatchObject({
      estado: 'priorizada',
      posicion_prioridad: 2,
      fecha_tentativa_despacho: null,
      logistica_id: null,
      transportista_id: null,
      patente_camion: null,
      conductor_nombre: null,
    });
    expect(auditoria).toHaveBeenCalled();
  });
});

describe('SolicitudesService.despacharSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.despacharSolicitud('s-1', USUARIO_ID, { 'sv-1': 'G-1' });
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_estado_no_calendarizado', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'priorizada' }))];
    const res = await SolicitudesService.despacharSolicitud('s-1', USUARIO_ID, { 'sv-1': 'G-1' });
    expect(res.error).toBe('Solo las solicitudes Calendarizadas pueden despacharse.');
  });

  it('should_reject_without_touching_state_when_a_vehicle_has_no_guide', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' }))];
    admin.results.solicitud_vehiculo = [fila([{ id: 'sv-1' }, { id: 'sv-2' }])];
    const res = await SolicitudesService.despacharSolicitud('s-1', USUARIO_ID, { 'sv-1': 'G-1' });
    expect(res).toEqual({ success: false, error: 'Falta el número de guía de 1 vehículo: no se puede despachar sin guía.' });
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'update')).toBe(false);
    expect(admin.callsTo('solicitud_vehiculo').some((c) => c[0] === 'update')).toBe(false);
  });

  it('should_save_guides_grouped_before_dispatching', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada', sucursal: 1 })), fila(null), fila(null), fila([])];
    admin.results.solicitud_vehiculo = [fila([{ id: 'sv-1' }, { id: 'sv-2' }, { id: 'sv-3' }])];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.despacharSolicitud('s-1', USUARIO_ID, { 'sv-1': ' 100 ', 'sv-2': '100', 'sv-3': '200' });

    expect(res).toEqual({ success: true });
    const updates = admin.callsTo('solicitud_vehiculo').filter((c) => c[0] === 'update' || c[0] === 'in');
    expect(updates).toEqual([
      ['update', { numero_guia: '100' }],
      ['in', 'id', ['sv-1', 'sv-2']],
      ['update', { numero_guia: '200' }],
      ['in', 'id', ['sv-3']],
    ]);
  });

  it('should_despachar_y_renumerar_cola', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [fila([{ id: 'sv-1' }])];
    admin.results.solicitud = [
      fila(minimo({ estado: 'calendarizada', sucursal: 1 })),
      fila(null),
      fila(null),
      fila([]),
    ];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.despacharSolicitud('s-1', USUARIO_ID, { 'sv-1': 'G-1' });
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toMatchObject({ estado: 'en_transito', posicion_prioridad: null });
    expect(typeof (update?.[1] as Record<string, unknown>).fecha_despacho).toBe('string');
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_devolver_error_de_bd', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' })), errorResult('boom')];
    admin.results.solicitud_vehiculo = [fila([{ id: 'sv-1' }])];
    const res = await SolicitudesService.despacharSolicitud('s-1', USUARIO_ID, { 'sv-1': 'G-1' });
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/código de soporte/);
    expect(res.error).not.toContain('boom');
  });
});

describe('SolicitudesService.cancelarDespacharSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.cancelarDespacharSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_estado_no_en_transito', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' }))];
    const res = await SolicitudesService.cancelarDespacharSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solo las solicitudes En Tránsito pueden volver a Calendarizadas.');
  });

  it('should_volver_a_calendarizada_y_auditar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ estado: 'en_transito', fecha_despacho: '2026-01-01' })),
      fila(null),
    ];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.cancelarDespacharSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toEqual({
      estado: 'calendarizada',
      fecha_despacho: null,
      fecha_inicio_transito: null,
      posicion_prioridad: null,
    });
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_clear_transit_start_and_keep_scheduled_date_when_dispatch_is_reverted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({
        estado: 'en_transito',
        fecha_despacho: '2026-01-01T10:00:00Z',
        fecha_inicio_transito: '2026-01-01T10:00:00Z',
        fecha_tentativa_despacho: '2026-01-01',
      })),
      fila(null),
    ];
    const auditoria = spyRegistrarAuditoria();

    await SolicitudesService.cancelarDespacharSolicitud('s-1', USUARIO_ID);

    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toMatchObject({ fecha_inicio_transito: null });
    expect(update?.[1]).not.toHaveProperty('fecha_tentativa_despacho');
    expect(auditoria).toHaveBeenCalledWith(
      USUARIO_ID, 'solicitud', 's-1', 'despacho',
      expect.objectContaining({ fecha_inicio_transito: '2026-01-01T10:00:00Z' }),
      expect.objectContaining({ fecha_inicio_transito: null })
    );
  });
});

describe('SolicitudesService.recibirSolicitud', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.recibirSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_estado_no_en_transito', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'calendarizada' }))];
    const res = await SolicitudesService.recibirSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solo las solicitudes En Tránsito pueden recibirse.');
  });

  it('should_devolver_error_si_el_usuario_no_existe', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'en_transito' }))];
    admin.results.usuario = [{ data: null, error: null }];
    const res = await SolicitudesService.recibirSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Usuario no encontrado.');
  });

  it('should_rechazar_jefe_local_de_otra_sucursal', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'en_transito' }))];
    admin.results.usuario = [fila({ rol: 'jefe_local', sucursal_id: 1 })];
    const res = await SolicitudesService.recibirSolicitud('s-1', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe('Solo el jefe de local de la sucursal destino puede recibir la solicitud.');
  });

  it('should_recibir_como_jefe_local_destino', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // El permiso multi-sucursal lo resuelve el RPC `usuario_tiene_sucursal`
    // (principal + sucursal a cargo), no `usuario.sucursal_id`.
    admin.rpc.mockResolvedValueOnce({ data: true, error: null });
    admin.results.solicitud = [fila(minimo({ estado: 'en_transito' })), fila(null)];
    admin.results.usuario = [fila({ rol: 'jefe_local', sucursal_id: 2 })];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.recibirSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').filter((c) => c[0] === 'update');
    expect(update[0]?.[1]).toMatchObject({ estado: 'entregada', posicion_prioridad: null });
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_recibir_como_administrador_sin_restringir_sucursal', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [fila(minimo({ estado: 'en_transito' })), fila(null)];
    admin.results.usuario = [fila({ rol: 'administrador', sucursal_id: 9 })];
    spyRegistrarAuditoria();
    const res = await SolicitudesService.recibirSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
  });
});

describe('SolicitudesService.getSucursalesOrigen', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  it('should_return_unique_known_branches', async () => {
    admin.results.solicitud_vehiculo = [fila([{ sucursal_origen: 3 }, { sucursal_origen: 3 }, { sucursal_origen: null }])];
    expect(await SolicitudesService.getSucursalesOrigen('s-1')).toEqual([3]);
  });

  it('should_return_empty_when_query_fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud_vehiculo = [errorResult('boom')];
    expect(await SolicitudesService.getSucursalesOrigen('s-1')).toEqual([]);
  });
});

describe('SolicitudesService.registrarRegresoEvento', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_release_vehicle_at_the_given_branch_and_audit', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'entregada', tipo_solicitud: 'evento' }))];
    admin.rpc.mockResolvedValueOnce({ data: null, error: null });
    const auditoria = spyRegistrarAuditoria();

    expect(await SolicitudesService.registrarRegresoEvento('s-1', 109, USUARIO_ID)).toEqual({ success: true });
    expect(admin.rpc).toHaveBeenCalledWith('fn_registrar_regreso_evento', { p_solicitud_id: 's-1', p_ubicacion: 109 });
    expect(auditoria.mock.calls[0][3]).toBe('regreso_evento');
  });

  it('should_reject_sales_other_states_or_missing_branch', async () => {
    admin.results.solicitud = [
      fila(minimo({ estado: 'entregada', tipo_solicitud: 'venta' })),
      fila(minimo({ estado: 'en_transito', tipo_solicitud: 'evento' })),
    ];
    expect((await SolicitudesService.registrarRegresoEvento('s-1', 109, USUARIO_ID)).success).toBe(false);
    expect((await SolicitudesService.registrarRegresoEvento('s-1', 109, USUARIO_ID)).success).toBe(false);
    expect((await SolicitudesService.registrarRegresoEvento('s-1', 0, USUARIO_ID)).error).toContain('a qué sucursal');
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});

describe('SolicitudesService.finalizarSolicitud', () => {
  it('should_reject_events_because_they_register_a_return', async () => {
    admin.reset();
    admin.results.solicitud = [fila(minimo({ estado: 'entregada', tipo_solicitud: 'evento' }))];
    expect((await SolicitudesService.finalizarSolicitud('s-1', USUARIO_ID)).error).toContain('registra el regreso');
  });

  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_devolver_error_si_no_se_encuentra', async () => {
    admin.results.solicitud = [{ data: null, error: null }];
    const res = await SolicitudesService.finalizarSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solicitud no encontrada.');
  });

  it('should_rechazar_estado_no_entregada', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'en_transito' }))];
    const res = await SolicitudesService.finalizarSolicitud('s-1', USUARIO_ID);
    expect(res.error).toBe('Solo las solicitudes Recepcionadas pueden entregarse al cliente.');
  });

  it('should_rechazar_sin_permisos', async () => {
    admin.results.solicitud = [
      fila(minimo({ estado: 'entregada', ejecutivo_id: 'otro', sucursal_destino: 2 })),
    ];
    admin.results.usuario = [fila({ rol: 'ejecutivo', sucursal_id: 1 })];
    const res = await SolicitudesService.finalizarSolicitud('s-1', USUARIO_ID);
    expect(res.success).toBe(false);
    expect(res.error).toBe(
      'Solo el jefe de local de la sucursal destino o el ejecutivo que creó la solicitud pueden finalizarla.'
    );
  });

  it('should_finalizar_como_ejecutivo_creador', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ estado: 'entregada', ejecutivo_id: USUARIO_ID })),
      fila(null),
    ];
    admin.results.usuario = [fila({ rol: 'ejecutivo', sucursal_id: 1 })];
    const auditoria = spyRegistrarAuditoria();

    const res = await SolicitudesService.finalizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toMatchObject({
      estado: 'finalizada',
      posicion_prioridad: null,
      fecha_entrega_cliente: expect.any(String),
    });
    expect(auditoria).toHaveBeenCalled();
  });

  it('should_finalizar_como_jefe_local_destino', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // El permiso multi-sucursal lo resuelve el RPC `usuario_tiene_sucursal`
    // (principal + sucursal a cargo), no `usuario.sucursal_id`.
    admin.rpc.mockResolvedValueOnce({ data: true, error: null });
    admin.results.solicitud = [
      fila(minimo({ estado: 'entregada', sucursal_destino: 2 })),
      fila(null),
    ];
    admin.results.usuario = [fila({ rol: 'jefe_local', sucursal_id: 2 })];
    spyRegistrarAuditoria();
    const res = await SolicitudesService.finalizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
  });

  it('should_finalizar_como_administrador', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.solicitud = [
      fila(minimo({ estado: 'entregada' })),
      fila(null),
    ];
    admin.results.usuario = [fila({ rol: 'administrador', sucursal_id: 9 })];
    spyRegistrarAuditoria();
    const res = await SolicitudesService.finalizarSolicitud('s-1', USUARIO_ID);
    expect(res).toEqual({ success: true });
  });
});

describe('SolicitudesService.validarVehiculosConUbicacion', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  it('should_return_null_when_every_vehicle_has_a_branch', async () => {
    admin.results.vehiculo = [fila([{ id: 'v-1', chasis: 'AAA', ubicacion: 101 }, { id: 'v-2', chasis: 'BBB', ubicacion: 102 }])];
    expect(await SolicitudesService.validarVehiculosConUbicacion(admin as never, ['v-1', 'v-2'])).toBeNull();
    expect(admin.callsTo('vehiculo')).toContainEqual(['in', 'id', ['v-1', 'v-2']]);
  });

  it('should_list_chassis_of_vehicles_without_branch', async () => {
    admin.results.vehiculo = [fila([{ id: 'v-1', chasis: 'AAA', ubicacion: null }, { id: 'v-2', chasis: 'BBB', ubicacion: 102 }])];
    expect(await SolicitudesService.validarVehiculosConUbicacion(admin as never, ['v-1', 'v-2'])).toBe(
      'El vehículo AAA no tiene sucursal de origen (en tránsito o en container). Asígnale una sucursal en el inventario antes de pedirlo.'
    );
  });

  it('should_reject_when_a_vehicle_no_longer_exists', async () => {
    admin.results.vehiculo = [fila([{ id: 'v-1', chasis: 'AAA', ubicacion: 101 }])];
    expect(await SolicitudesService.validarVehiculosConUbicacion(admin as never, ['v-1', 'v-9'])).toBe(
      'Uno o más vehículos seleccionados ya no existen en el inventario.'
    );
  });

  it('should_skip_query_when_there_are_no_vehicles', async () => {
    expect(await SolicitudesService.validarVehiculosConUbicacion(admin as never, [])).toBeNull();
    expect(admin.callsTo('vehiculo')).toHaveLength(0);
  });
});

describe('SolicitudesService: venta desde la sucursal (R1)', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
    vi.spyOn(SolicitudesService, 'validarVehiculosConUbicacion').mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_mark_without_transfer_and_skip_approval_queue_when_created_approved', async () => {
    vi.spyOn(SolicitudesService, 'getSolicitudCompleta').mockResolvedValue(null);
    admin.results.solicitud_vehiculo = [fila([]), fila(null)];
    admin.results.vehiculo = [fila([{ id: 'v-1', ubicacion: 101 }])];
    admin.results.solicitud = [fila({ id: 's-new' })];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.createSolicitud(
      { sucursal: 101, sucursal_destino: 101, tipo_solicitud: 'venta', estado: 'aprobada' },
      'v-1',
      USUARIO_ID
    );

    expect(res.success).toBe(true);
    const insert = admin.callsTo('solicitud').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toMatchObject({ sin_traslado: true, estado: 'entregada' });
    expect(typeof (insert?.[1] as Record<string, unknown>).fecha_confirmacion).toBe('string');
  });

  it('should_approve_a_sale_without_transfer_straight_to_ready_for_delivery', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente_aprobacion', sin_traslado: true })), fila([{ id: 's-1' }])];
    spyRegistrarAuditoria();

    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, '2099-01-01');

    expect(res).toEqual({ success: true, sinTraslado: true });
    const update = admin.callsTo('solicitud').find((c) => c[0] === 'update');
    expect(update?.[1]).toMatchObject({ estado: 'entregada' });
  });
});

describe('horasRestantesInsistencia', () => {
  const AHORA = Date.parse('2026-11-12T12:00:00Z');

  it('should_round_up_the_remaining_hours_within_the_cooldown', () => {
    expect(horasRestantesInsistencia('2026-11-12T10:30:00Z', AHORA)).toBe(23);
  });

  it('should_return_null_once_the_cooldown_has_passed', () => {
    expect(horasRestantesInsistencia('2026-11-11T12:00:00Z', AHORA)).toBeNull();
    expect(horasRestantesInsistencia('2026-11-01T00:00:00Z', AHORA)).toBeNull();
  });
});

describe('SolicitudesService.getCooldownsInsistencia (QA #2)', () => {
  const AHORA = Date.parse('2026-11-12T12:00:00Z');

  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_resolve_every_request_with_a_single_query_using_the_most_recent_insistence', async () => {
    admin.results.insistencia = [
      fila([
        { solicitud_id: 's-1', created_at: '2026-11-12T10:00:00Z' },
        { solicitud_id: 's-1', created_at: '2026-11-11T20:00:00Z' },
      ]),
    ];

    const res = await SolicitudesService.getCooldownsInsistencia(['s-1', 's-2', 's-1'], 'e-1', AHORA);

    expect(res).toEqual({ 's-1': 22, 's-2': null });
    const llamadas = admin.callsTo('insistencia');
    expect(llamadas.filter((c) => c[0] === 'select')).toHaveLength(1);
    expect(llamadas).toContainEqual(['in', 'solicitud_id', ['s-1', 's-2']]);
    expect(llamadas).toContainEqual(['eq', 'usuario_id', 'e-1']);
    expect(llamadas).toContainEqual(['gte', 'created_at', '2026-11-11T12:00:00.000Z']);
  });

  it('should_split_large_lists_in_batches_of_100_ids', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `s-${i}`);
    admin.results.insistencia = [fila([]), fila([])];

    const res = await SolicitudesService.getCooldownsInsistencia(ids, 'e-1', AHORA);

    expect(Object.keys(res)).toHaveLength(150);
    const ins = admin.callsTo('insistencia').filter((c) => c[0] === 'in');
    expect(ins.map((c) => (c[2] as string[]).length)).toEqual([100, 50]);
  });

  it('should_not_query_when_there_are_no_ids_and_keep_going_after_an_error', async () => {
    expect(await SolicitudesService.getCooldownsInsistencia([], 'e-1', AHORA)).toEqual({});
    expect(admin.callsTo('insistencia')).toHaveLength(0);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.insistencia = [{ data: null, error: { message: 'boom' } }];
    expect(await SolicitudesService.getCooldownsInsistencia(['s-1'], 'e-1', AHORA)).toEqual({ 's-1': null });
  });
});

describe('SolicitudesService: tiempos de traslado', () => {
  // Zonas: 101 y 410 en Centro (2), 126 en Sur (4), 999 sin zona. Centro → Sur: 7 días hábiles.
  const ZONAS_SUCURSAL = [
    { id: 101, zona_id: 2 },
    { id: 410, zona_id: 2 },
    { id: 126, zona_id: 4 },
    { id: 999, zona_id: null },
  ];

  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
    // 2026-12-15 es martes: + 7 días hábiles = 2026-12-24.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T12:00:00'));
    vi.spyOn(SolicitudesService, 'validarVehiculosConUbicacion').mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should_reject_date_before_farthest_vehicle_transfer_when_validating', async () => {
    admin.results.vehiculo = [fila([{ id: 'v-1', ubicacion: 101 }, { id: 'v-2', ubicacion: 410 }])];
    admin.results.sucursal = [fila(ZONAS_SUCURSAL)];
    const error = await SolicitudesService.validarFechaPorTraslado(adminClient, '2026-12-23', ['v-1', 'v-2'], 126);
    expect(error).toContain('24/12/2026');
    expect(error).toContain('Centro → Sur: 7 días hábiles');
    expect(admin.callsTo('sucursal')).toContainEqual(['in', 'id', [101, 410, 126]]);
  });

  it('should_accept_date_from_minimum_or_when_zone_is_missing_or_no_vehicles', async () => {
    admin.results.vehiculo = [fila([{ id: 'v-2', ubicacion: 410 }]), fila([{ id: 'v-9', ubicacion: 999 }])];
    admin.results.sucursal = [fila(ZONAS_SUCURSAL), fila(ZONAS_SUCURSAL)];
    expect(await SolicitudesService.validarFechaPorTraslado(adminClient, '2026-12-24', ['v-2'], 126)).toBeNull();
    expect(await SolicitudesService.validarFechaPorTraslado(adminClient, '2026-12-16', ['v-9'], 126)).toBeNull();
    expect(await SolicitudesService.validarFechaPorTraslado(adminClient, '2026-12-16', [], 126)).toBeNull();
  });

  it('should_use_two_days_between_branches_of_the_same_zone', async () => {
    admin.results.sucursal = [fila(ZONAS_SUCURSAL)];
    const error = await SolicitudesService.errorPlazoDesdeOrigenes(adminClient, '2026-12-16', [410], 101);
    expect(error).toContain('dentro de la zona Centro: 2 días hábiles');
  });

  it('should_report_error_when_branch_zones_cannot_be_read', async () => {
    admin.results.sucursal = [errorResult('boom')];
    expect(await SolicitudesService.errorPlazoDesdeOrigenes(adminClient, '2026-12-16', [410], 101)).toBeTruthy();
  });

  it('should_not_create_request_when_date_is_shorter_than_transfer', async () => {
    admin.results.solicitud_vehiculo = [fila([])];
    admin.results.vehiculo = [fila([{ id: 'v-2', ubicacion: 410 }]), fila([{ id: 'v-2', ubicacion: 410 }])];
    admin.results.sucursal = [fila(ZONAS_SUCURSAL)];

    const res = await SolicitudesService.createSolicitud(
      { sucursal: 126, sucursal_destino: 126, tipo_solicitud: 'venta', fecha_limite: '2026-12-17' },
      'v-2',
      USUARIO_ID
    );

    expect(res.success).toBe(false);
    expect(res.error).toContain('Centro → Sur');
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'insert')).toBe(false);
  });

  it('should_not_approve_when_date_is_shorter_than_transfer', async () => {
    admin.results.solicitud = [fila(minimo({ estado: 'pendiente_aprobacion', sucursal: 126, sucursal_destino: 126 }))];
    admin.results.solicitud_vehiculo = [fila([{ vehiculo_id: 'v-2', sucursal_origen: 410 }])];
    admin.results.sucursal = [fila(ZONAS_SUCURSAL)];

    const res = await SolicitudesService.aprobarSolicitud('s-1', USUARIO_ID, '2026-12-18');

    expect(res.success).toBe(false);
    expect(res.error).toContain('24/12/2026');
    expect(admin.callsTo('solicitud').some((c) => c[0] === 'update')).toBe(false);
  });
});

describe('SolicitudesService.getCorreosAdministradores', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_return_active_admin_emails', async () => {
    admin.results.usuario = [fila([{ email: 'a@empresa.cl' }, { email: null }, { email: 'b@empresa.cl' }])];
    expect(await SolicitudesService.getCorreosAdministradores()).toEqual(['a@empresa.cl', 'b@empresa.cl']);
    expect(admin.callsTo('usuario')).toContainEqual(['eq', 'rol', 'administrador']);
    expect(admin.callsTo('usuario')).toContainEqual(['eq', 'activo', true]);
  });

  it('should_return_empty_list_when_query_fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    admin.results.usuario = [errorResult('boom')];
    expect(await SolicitudesService.getCorreosAdministradores()).toEqual([]);
  });
});
