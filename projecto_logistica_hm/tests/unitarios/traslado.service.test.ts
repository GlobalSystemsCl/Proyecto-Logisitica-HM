import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseMock, fila, filaConCount } from '../mocks/supabase';
import { ESTADOS_BLOQUEAN_VEHICULO, SolicitudesService } from '@/services/solicitudes.service';

const admin = createSupabaseMock();

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => admin,
}));

const { MENSAJE_CONFLICTO_TRASLADO, TrasladoService } = await import('@/services/traslado.service');

function filaVehiculo(overrides: Record<string, unknown> = {}) {
  return {
    id: 'veh-1',
    chasis: '1HGCM82633A004352',
    patente: 'ABCD-12',
    marca: 'Toyota',
    modelo: 'Corolla',
    anio: 2024,
    color: 'Negro',
    ubicacion: 1,
    sucursal: { nombre: 'Sucursal Centro' },
    ...overrides,
  };
}

function nodoTraslado(vehiculoId: string) {
  return { vehiculo_id: vehiculoId };
}

function filaTraslado(overrides: Record<string, unknown> = {}) {
  return {
    id: 't-1',
    origen_id: 1,
    destino_id: 2,
    logistica_id: 'log-1',
    estado: 'pendiente',
    fecha_despacho: null,
    fecha_recepcion: null,
    observacion: null,
    created_at: '2026-01-01T10:00:00Z',
    updated_at: '2026-01-01T10:00:00Z',
    origen: { nombre: 'Sucursal Norte' },
    destino: { nombre: 'Sucursal Sur' },
    logistica: { nombre: 'Ana', apellido: 'Pérez' },
    traslado_interno_vehiculo: [
      {
        id: 'tv-1',
        disponibilidad: 'reservado',
        vehiculo_id: 'veh-1',
        vehiculo: {
          id: 'veh-1',
          chasis: '1HGCM82633A004352',
          patente: 'ABCD-12',
          marca: 'Toyota',
          modelo: 'Corolla',
          anio: 2024,
          color: 'Negro',
          ubicacion: 1,
        },
      },
    ],
    ...overrides,
  };
}

describe('TrasladoService', () => {
  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('getVehiculosParaTraslado', () => {
    function filaRpc(overrides: Record<string, unknown> = {}) {
      const { sucursal, ...v } = filaVehiculo(overrides);
      return { ...v, ubicacion_nombre: (sucursal as { nombre: string } | null)?.nombre ?? null, total: 25 };
    }

    const SIN_FUNCION = { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } };

    it('should_return_vehiculos_paginated_when_no_filter', async () => {
      admin.rpc.mockResolvedValueOnce({ data: [filaRpc({ id: 'veh-1' }), filaRpc({ id: 'veh-2' })], error: null });
      admin.results.traslado_interno_vehiculo = [fila([])];

      const res = await TrasladoService.getVehiculosParaTraslado('', 1, 12);

      expect(res.vehiculos).toHaveLength(2);
      expect(res.total).toBe(25);
      expect(res.page).toBe(1);
      expect(res.totalPages).toBe(3);
      expect(res.vehiculos[0]).toMatchObject({
        id: 'veh-1',
        patente: 'ABCD-12',
        ubicacion_nombre: 'Sucursal Centro',
        en_traslado_activo: false,
      });
      expect(res.vehiculos[0]).not.toHaveProperty('total');
    });

    it('should_call_rpc_with_filters_and_offset_when_searching', async () => {
      admin.rpc.mockResolvedValueOnce({ data: [], error: null });

      await TrasladoService.getVehiculosParaTraslado(' ab%c ', 3, 12, { sucursalId: 3, marca: 'Toyota' });

      expect(admin.rpc).toHaveBeenCalledWith('fn_vehiculos_disponibles_traslado', {
        p_busqueda: 'abc',
        p_sucursal_id: 3,
        p_marca: 'Toyota',
        p_limite: 12,
        p_desplazamiento: 24,
      });
    });

    it('should_send_null_filters_when_none_provided', async () => {
      admin.rpc.mockResolvedValueOnce({ data: [], error: null });

      await TrasladoService.getVehiculosParaTraslado('', 1, 12);

      expect(admin.rpc).toHaveBeenCalledWith('fn_vehiculos_disponibles_traslado', expect.objectContaining({
        p_busqueda: null,
        p_sucursal_id: null,
        p_marca: null,
      }));
    });

    it('should_clamp_page_and_page_size_before_querying', async () => {
      admin.rpc.mockResolvedValueOnce({ data: [], error: null });

      const res = await TrasladoService.getVehiculosParaTraslado('', 0, 500);

      expect(res.page).toBe(1);
      expect(res.pageSize).toBe(100);
      expect(admin.rpc).toHaveBeenCalledWith('fn_vehiculos_disponibles_traslado', expect.objectContaining({
        p_limite: 100,
        p_desplazamiento: 0,
      }));
    });

    it('should_mark_vehicles_in_active_traslado_when_they_are_in_table', async () => {
      admin.rpc.mockResolvedValueOnce({ data: [filaRpc({ id: 'veh-1' }), filaRpc({ id: 'veh-2' })], error: null });
      admin.results.traslado_interno_vehiculo = [fila([nodoTraslado('veh-1')])];

      const res = await TrasladoService.getVehiculosParaTraslado('', 1, 12);

      expect(res.vehiculos[0].en_traslado_activo).toBe(true);
      expect(res.vehiculos[1].en_traslado_activo).toBe(false);
    });

    it('should_return_empty_result_when_no_vehiculos_match', async () => {
      admin.rpc.mockResolvedValueOnce({ data: [], error: null });

      const res = await TrasladoService.getVehiculosParaTraslado('sin-resultado', 1, 12);

      expect(res.vehiculos).toEqual([]);
      expect(res.total).toBe(0);
      expect(res.totalPages).toBe(0);
      expect(admin.callsTo('traslado_interno_vehiculo')).toHaveLength(0);
    });

    it('should_return_empty_result_when_rpc_fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      admin.rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom', code: 'XX000' } });

      const res = await TrasladoService.getVehiculosParaTraslado('', 1, 12);

      expect(res.vehiculos).toEqual([]);
      expect(res.total).toBe(0);
      expect(admin.callsTo('vehiculo')).toHaveLength(0);
    });

    it('should_use_previous_query_when_rpc_does_not_exist', async () => {
      admin.rpc.mockResolvedValueOnce(SIN_FUNCION);
      admin.results.vehiculo = [filaConCount(25, [filaVehiculo({ id: 'veh-1' })])];
      admin.results.traslado_interno_vehiculo = [fila([])];

      const res = await TrasladoService.getVehiculosParaTraslado('abc', 1, 12);

      expect(res.total).toBe(25);
      expect(res.vehiculos[0]).toMatchObject({ id: 'veh-1', ubicacion_nombre: 'Sucursal Centro' });
      const orCall = admin.callsTo('vehiculo').find((c) => c[0] === 'or');
      expect(orCall?.[1]).toBe('patente.ilike.%abc%,chasis.ilike.%abc%');
      const order = admin.callsTo('vehiculo').find((c) => c[0] === 'order');
      expect(order?.[1]).toBe('chasis');
    });

    it('should_exclude_reservados_y_vendidos_when_using_previous_query', async () => {
      admin.rpc.mockResolvedValueOnce(SIN_FUNCION);
      admin.results.solicitud_vehiculo = [fila([{ vehiculo_id: 'veh-res' }]), fila([{ vehiculo_id: 'veh-vend' }])];
      admin.results.vehiculo = [filaConCount(1, [filaVehiculo({ id: 'veh-1' })])];
      admin.results.traslado_interno_vehiculo = [fila([])];

      const res = await TrasladoService.getVehiculosParaTraslado('', 1, 12, { sucursalId: 3, marca: 'Toyota' });

      expect(res.vehiculos).toHaveLength(1);
      const notCall = admin.callsTo('vehiculo').find((c) => c[0] === 'not');
      expect(notCall).toEqual(['not', 'id', 'in', '(veh-res,veh-vend)']);
      const eqCalls = admin.callsTo('vehiculo').filter((c) => c[0] === 'eq');
      expect(eqCalls).toEqual(expect.arrayContaining([['eq', 'ubicacion', 3], ['eq', 'marca', 'Toyota']]));
    });

    it('should_return_empty_result_when_previous_query_fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      admin.rpc.mockResolvedValueOnce(SIN_FUNCION);
      admin.results.vehiculo = [{ data: null, error: { message: 'boom' } }];

      const res = await TrasladoService.getVehiculosParaTraslado('', 1, 12);

      expect(res.vehiculos).toEqual([]);
      expect(res.total).toBe(0);
    });
  });

  describe('getTrasladosDespachados', () => {
    it('should_query_dispatch_range_with_one_day_margin_and_origin_scope', async () => {
      admin.results.traslado_interno = [fila([filaTraslado({ estado: 'en_transito', fecha_despacho: '2026-10-05T15:00:00Z' })])];

      const res = await TrasladoService.getTrasladosDespachados('2026-10-01', '2026-10-15', [6, 7]);

      expect(res).toHaveLength(1);
      const llamadas = admin.callsTo('traslado_interno');
      expect(llamadas).toContainEqual(['gte', 'fecha_despacho', '2026-09-30']);
      expect(llamadas).toContainEqual(['lte', 'fecha_despacho', '2026-10-16T23:59:59.999Z']);
      expect(llamadas).toContainEqual(['in', 'origen_id', [6, 7]]);
      expect(llamadas.some((c) => c[0] === 'range')).toBe(true);
    });

    it('should_not_filter_origin_when_scope_is_all', async () => {
      admin.results.traslado_interno = [fila([])];
      await TrasladoService.getTrasladosDespachados('2026-10-01', '2026-10-15', null);
      expect(admin.callsTo('traslado_interno').some((c) => c[0] === 'in')).toBe(false);
    });

    it('should_return_empty_without_querying_when_scope_is_empty', async () => {
      expect(await TrasladoService.getTrasladosDespachados('2026-10-01', '2026-10-15', [])).toEqual([]);
      expect(admin.callsTo('traslado_interno')).toHaveLength(0);
    });

    it('should_return_empty_when_query_fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      admin.results.traslado_interno = [{ data: null, error: { message: 'boom' } }];
      expect(await TrasladoService.getTrasladosDespachados('2026-10-01', '2026-10-15', null)).toEqual([]);
    });
  });

  describe('despacharTraslado', () => {
    const datos = { numeroGuia: '  GD 77 ', transporte: { transportistaId: 'tr-1', patente: 'abcd-12', conductorNombre: 'Ana Soto' } };
    const camion = () => fila({ conductor_nombre: 'Pedro', activo: true, transportista_id: 'tr-1', empresa: { activo: true } });

    it('should_save_guide_and_transport_in_one_transaction_and_audit', async () => {
      admin.results.traslado_interno = [fila(filaTraslado())];
      admin.results.camion = [camion()];
      admin.rpc.mockResolvedValueOnce({ data: '2026-12-15T12:00:00Z', error: null });
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      expect(await TrasladoService.despacharTraslado('t-1', 'log-1', datos)).toEqual({ success: true });
      expect(admin.rpc).toHaveBeenCalledWith('fn_despachar_traslado_interno', {
        p_traslado_id: 't-1',
        p_usuario_id: 'log-1',
        p_numero_guia: 'GD 77',
        p_transportista_id: 'tr-1',
        p_patente: 'ABCD12',
        p_conductor: 'Ana Soto',
      });
      expect(auditoria.mock.calls[0][5]).toMatchObject({ estado: 'en_transito', numero_guia: 'GD 77', patente_camion: 'ABCD12' });
    });

    it('should_let_zone_logistica_dispatch_and_reject_others', async () => {
      admin.results.traslado_interno = [fila(filaTraslado()), fila(filaTraslado())];
      admin.results.usuario = [fila({ rol: 'logistica' }), fila({ rol: 'logistica' })];
      admin.results.camion = [camion()];
      admin.rpc.mockResolvedValueOnce({ data: '2026-12-15T12:00:00Z', error: null });
      vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);
      const zona = vi.spyOn(TrasladoService, 'tieneZonaDelTraslado').mockResolvedValueOnce(true).mockResolvedValueOnce(false);

      expect(await TrasladoService.despacharTraslado('t-1', 'log-9', datos)).toEqual({ success: true });
      expect((await TrasladoService.despacharTraslado('t-1', 'log-9', datos)).error).toContain('la de la zona');
      expect(admin.rpc).toHaveBeenCalledTimes(1);
      zona.mockRestore();
    });

    it('should_dispatch_with_company_only_when_plate_and_driver_are_empty', async () => {
      admin.results.traslado_interno = [fila(filaTraslado())];
      admin.results.transportista = [fila({ id: 'tr-1', activo: true })];
      admin.rpc.mockResolvedValueOnce({ data: '2026-12-15T12:00:00Z', error: null });
      vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      const transporte = { transportistaId: 'tr-1', patente: '', conductorNombre: '' };
      expect(await TrasladoService.despacharTraslado('t-1', 'log-1', { numeroGuia: 'GD 77', transporte })).toEqual({ success: true });
      expect(admin.rpc).toHaveBeenCalledWith(
        'fn_despachar_traslado_interno',
        expect.objectContaining({ p_transportista_id: 'tr-1', p_patente: null, p_conductor: null })
      );
    });

    it('should_reject_without_guide_or_company', async () => {
      admin.results.traslado_interno = [fila(filaTraslado())];

      expect((await TrasladoService.despacharTraslado('t-1', 'log-1', { ...datos, numeroGuia: ' ' })).error).toContain('Indica el número de guía');
      expect((await TrasladoService.despacharTraslado('t-1', 'log-1', { ...datos, transporte: null })).error).toContain('empresa de transporte');
      expect(admin.rpc).not.toHaveBeenCalled();
    });

    it('should_return_database_message_without_auditing_when_state_changed', async () => {
      admin.results.traslado_interno = [fila(filaTraslado())];
      admin.results.camion = [camion()];
      admin.rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'Solo los traslados pendientes pueden despacharse.' } });
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      expect(await TrasladoService.despacharTraslado('t-1', 'log-1', datos)).toEqual({
        success: false,
        error: 'Solo los traslados pendientes pueden despacharse.',
      });
      expect(auditoria).not.toHaveBeenCalled();
    });
  });

  describe('revertirDespachoTraslado', () => {
    const enTransito = () => fila(filaTraslado({ estado: 'en_transito', patente_camion: 'ABCD12' }));

    it('should_return_to_pending_and_audit_previous_data_when_in_transit', async () => {
      admin.results.traslado_interno = [enTransito()];
      admin.rpc.mockResolvedValueOnce({ data: null, error: null });
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      expect(await TrasladoService.revertirDespachoTraslado('t-1', 'log-1')).toEqual({ success: true });
      expect(admin.rpc).toHaveBeenCalledWith('fn_revertir_despacho_traslado_interno', { p_traslado_id: 't-1' });
      expect(auditoria.mock.calls[0].slice(1, 4)).toEqual(['traslado_interno', 't-1', 'despacho_revertido']);
      expect(auditoria.mock.calls[0][4]).toMatchObject({ estado: 'en_transito', patente_camion: 'ABCD12' });
    });

    it('should_reject_when_missing_not_in_transit_or_without_permission', async () => {
      admin.results.traslado_interno = [fila(null), fila(filaTraslado()), enTransito()];
      admin.results.usuario = [fila({ rol: 'jefe_local' })];

      expect((await TrasladoService.revertirDespachoTraslado('t-1', 'log-1')).error).toBe('Traslado no encontrado.');
      expect((await TrasladoService.revertirDespachoTraslado('t-1', 'log-1')).error).toContain('En tránsito');
      expect((await TrasladoService.revertirDespachoTraslado('t-1', 'jl-1')).error).toContain('pueden revertir');
      expect(admin.rpc).not.toHaveBeenCalled();
    });

    it('should_return_error_without_auditing_when_database_rejects', async () => {
      admin.results.traslado_interno = [enTransito()];
      admin.rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'Solo se revierte el despacho de un traslado en tránsito.' } });
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      expect((await TrasladoService.revertirDespachoTraslado('t-1', 'log-1')).success).toBe(false);
      expect(auditoria).not.toHaveBeenCalled();
    });
  });

  describe('crearTraslado', () => {
    it('should_crear_traslado_cuando_todos_los_vehiculos_estan_liberados_sin_validar_slots', async () => {
      admin.results.sucursal = [fila([{ id: 1 }, { id: 2 }])];
      admin.results.usuario = [fila({ id: 'log-1', rol: 'logistica', activo: true })];
      admin.results.traslado_interno_vehiculo = [fila([]), fila(null)];
      admin.results.solicitud_vehiculo = [fila([]), fila([])];
      admin.results.traslado_interno = [fila({ id: 't-1' }), fila(filaTraslado())];
      admin.results.vehiculo = [fila([{ id: 'veh-1', chasis: 'CH1', ubicacion: 1 }])];
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      const res = await TrasladoService.crearTraslado(
        { origen_id: 1, destino_id: 2 },
        ['veh-1'],
        'log-1'
      );

      expect(res.success).toBe(true);
      expect(admin.callsTo('traslado_interno_vehiculo')).toContainEqual([
        'insert',
        [{ traslado_id: 't-1', vehiculo_id: 'veh-1' }],
      ]);
      expect(res.traslado?.id).toBe('t-1');
      const insert = admin.callsTo('traslado_interno').find((c) => c[0] === 'insert');
      // El camión se indica al despachar.
      expect(insert?.[1]).not.toHaveProperty('patente_camion');
      expect(JSON.stringify(admin.callsTo('sucursal'))).not.toContain('slots');
      expect(admin.callsTo('solicitud_vehiculo').length).toBeGreaterThan(0);
      expect(auditoria).toHaveBeenCalled();
    });

    it('should_reject_when_vehicle_has_no_branch_or_is_in_another_branch', async () => {
      const preparar = (ubicacion: number | null) => {
        admin.reset();
        admin.results.sucursal = [fila([{ id: 1 }, { id: 2 }])];
        admin.results.usuario = [fila({ id: 'log-1', rol: 'logistica', activo: true })];
        admin.results.traslado_interno_vehiculo = [fila([])];
        admin.results.solicitud_vehiculo = [fila([]), fila([])];
        admin.results.vehiculo = [fila([{ id: 'veh-1', chasis: 'CH1', ubicacion }])];
      };
      const entrada = { origen_id: 1, destino_id: 2 };

      preparar(null);
      const sinUbicacion = await TrasladoService.crearTraslado(entrada, ['veh-1'], 'log-1');
      expect(sinUbicacion.error).toContain('El vehículo CH1 no tiene sucursal de origen');

      preparar(5);
      const otraSucursal = await TrasladoService.crearTraslado(entrada, ['veh-1'], 'log-1');
      expect(otraSucursal.error).toBe('El vehículo CH1 no está en la sucursal de origen del traslado.');
      expect(admin.callsTo('traslado_interno').filter((c) => c[0] === 'insert')).toHaveLength(0);
    });

    it('should_rechazar_traslado_cuando_un_vehiculo_esta_vendido', async () => {
      admin.results.sucursal = [fila([{ id: 1 }, { id: 2 }])];
      admin.results.usuario = [fila({ id: 'log-1', rol: 'logistica', activo: true })];
      admin.results.traslado_interno_vehiculo = [fila([])];
      admin.results.solicitud_vehiculo = [fila([]), fila([{ vehiculo_id: 'veh-2' }])];

      const res = await TrasladoService.crearTraslado(
        { origen_id: 1, destino_id: 2 },
        ['veh-2'],
        'log-1'
      );

      expect(res.success).toBe(false);
      expect(res.error).toBe('Solo los vehículos disponibles pueden trasladarse.');
      expect(admin.callsTo('traslado_interno').filter((c) => c[0] === 'insert')).toHaveLength(0);
    });

    it('should_rechazar_traslado_cuando_un_vehiculo_esta_reservado_en_solicitud_activa', async () => {
      admin.results.sucursal = [fila([{ id: 1 }, { id: 2 }])];
      admin.results.usuario = [fila({ id: 'log-1', rol: 'logistica', activo: true })];
      admin.results.traslado_interno_vehiculo = [fila([])];
      admin.results.solicitud_vehiculo = [fila([{ vehiculo_id: 'veh-2' }]), fila([])];

      const res = await TrasladoService.crearTraslado(
        { origen_id: 1, destino_id: 2 },
        ['veh-2'],
        'log-1'
      );

      expect(res.success).toBe(false);
      expect(res.error).toBe('Solo los vehículos disponibles pueden trasladarse.');
      expect(admin.callsTo('traslado_interno').filter((c) => c[0] === 'insert')).toHaveLength(0);
    });

    it('should_check_reservations_including_received_requests_when_creating_a_transfer', async () => {
      // Hallazgo #44: un vehículo recepcionado (falta entregarlo al cliente) no se traslada.
      admin.results.sucursal = [fila([{ id: 1 }, { id: 2 }])];
      admin.results.usuario = [fila({ id: 'log-1', rol: 'logistica', activo: true })];
      admin.results.traslado_interno_vehiculo = [fila([])];
      admin.results.solicitud_vehiculo = [fila([{ vehiculo_id: 'veh-2' }]), fila([])];

      await TrasladoService.crearTraslado(
        { origen_id: 1, destino_id: 2 },
        ['veh-2'],
        'log-1'
      );

      expect(admin.callsTo('solicitud_vehiculo')).toContainEqual(['in', 'solicitud.estado', [...ESTADOS_BLOQUEAN_VEHICULO]]);
    });
  });

  describe('crearTraslado: un vehículo por traslado (R14)', () => {
    it('should_reject_when_more_than_one_vehicle_is_selected', async () => {
      const res = await TrasladoService.crearTraslado({ origen_id: 1, destino_id: 2 }, ['veh-1', 'veh-2'], 'log-1');
      expect(res).toEqual({ success: false, error: 'Cada traslado interno lleva un solo vehículo.' });
      expect(admin.callsTo('traslado_interno')).toHaveLength(0);
    });

    it('should_reject_when_no_vehicle_is_selected', async () => {
      const res = await TrasladoService.crearTraslado({ origen_id: 1, destino_id: 2 }, [], 'log-1');
      expect(res).toEqual({ success: false, error: 'Debes seleccionar el vehículo del traslado.' });
    });
  });

  describe('cancelarTraslado (R8)', () => {
    it('should_cancel_through_rpc_when_user_is_the_assigned_logistica', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'en_transito' }))];
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      const res = await TrasladoService.cancelarTraslado('t-1', 'log-1', 'Camión en panne', 1);

      expect(res).toEqual({ success: true, estadoAnterior: 'en_transito' });
      expect(admin.rpc).toHaveBeenCalledWith('fn_cancelar_traslado_interno', {
        p_traslado_id: 't-1',
        p_usuario_id: 'log-1',
        p_motivo: 'Camión en panne',
        p_ubicacion: 1,
      });
      expect(auditoria).toHaveBeenCalledWith(
        'log-1',
        'traslado_interno',
        't-1',
        'cancelacion_transito',
        { estado: 'en_transito' },
        { estado: 'cancelado', motivo: 'Camión en panne', ubicacion: 1 }
      );
    });

    it('should_allow_logistica_of_the_zone_and_accept_vehicle_without_location', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'en_transito', logistica_id: 'otro' }))];
      admin.results.usuario_zona = [fila([{ zona_id: 7, zona: { id: 7, nombre: 'Norte' } }])];
      admin.results.sucursal = [fila([{ id: 1 }])];
      vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      const res = await TrasladoService.cancelarTraslado('t-1', 'log-1', 'Accidente en ruta', null);

      expect(res).toEqual({ success: true, estadoAnterior: 'en_transito' });
      expect(admin.rpc).toHaveBeenCalledWith(
        'fn_cancelar_traslado_interno',
        expect.objectContaining({ p_ubicacion: null })
      );
    });

    it('should_reject_logistica_outside_the_zone', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'en_transito', logistica_id: 'otro' }))];
      admin.results.usuario_zona = [fila([{ zona_id: 9, zona: { id: 9, nombre: 'Sur' } }])];
      admin.results.sucursal = [fila([{ id: 5 }])];

      const res = await TrasladoService.cancelarTraslado('t-1', 'log-1', 'Accidente en ruta', null);

      expect(res.success).toBe(false);
      expect(admin.rpc).not.toHaveBeenCalled();
    });

    it('should_reject_when_traslado_is_already_closed', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'recepcionado' }))];
      const res = await TrasladoService.cancelarTraslado('t-1', 'log-1', 'Motivo válido', 1);
      expect(res).toEqual({ success: false, error: 'Solo los traslados pendientes o en tránsito pueden cancelarse.' });
    });

    it('should_cancel_pending_traslado_as_admin_keeping_vehicle_at_origin', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'pendiente', logistica_id: 'otro' }))];
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      const res = await TrasladoService.cancelarTraslado('t-1', 'adm-1', 'Creado por error', null, true);

      expect(res).toEqual({ success: true, estadoAnterior: 'pendiente' });
      expect(admin.rpc).toHaveBeenCalledWith('fn_cancelar_traslado_interno', expect.objectContaining({ p_ubicacion: 1 }));
      expect(auditoria.mock.calls[0][3]).toBe('cancelacion');
    });

    it('should_reject_admin_when_traslado_is_in_transit', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'en_transito' }))];
      const res = await TrasladoService.cancelarTraslado('t-1', 'adm-1', 'Motivo válido', null, true);
      expect(res).toEqual({ success: false, error: 'Solo Logística puede cancelar un traslado en tránsito.' });
      expect(admin.rpc).not.toHaveBeenCalled();
    });

    it('should_report_conflict_when_receiving_a_traslado_changed_by_another_user', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'en_transito' })), fila([])];
      admin.results.usuario = [fila({ rol: 'administrador' })];
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);
      const res = await TrasladoService.recibirTraslado('t-1', 'adm-1', { conNovedades: false });
      expect(res).toEqual({ success: false, error: MENSAJE_CONFLICTO_TRASLADO });
      expect(auditoria).not.toHaveBeenCalled();
    });

    it('should_reject_short_reason_without_querying', async () => {
      const res = await TrasladoService.cancelarTraslado('t-1', 'log-1', 'no', 1);
      expect(res.success).toBe(false);
      expect(admin.callsTo('traslado_interno')).toHaveLength(0);
    });

    it('should_return_business_message_when_rpc_fails_with_P0001', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'en_transito' }))];
      admin.rpc.mockResolvedValueOnce({
        data: null,
        error: { code: 'P0001', message: 'La sucursal indicada como ubicación no existe.' },
      });

      const res = await TrasladoService.cancelarTraslado('t-1', 'log-1', 'Motivo válido', 99);

      expect(res).toEqual({ success: false, error: 'La sucursal indicada como ubicación no existe.' });
    });
  });

  describe('recibirTraslado con registro (R13)', () => {
    it('should_store_reception_news_and_audit_them', async () => {
      admin.results.traslado_interno = [fila(filaTraslado({ estado: 'en_transito' })), fila(null)];
      admin.results.usuario = [fila({ rol: 'administrador' })];
      const auditoria = vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);

      const res = await TrasladoService.recibirTraslado('t-1', 'adm-1', { conNovedades: true, observacion: ' Rayón ' });

      expect(res).toEqual({ success: true });
      const update = admin.callsTo('traslado_interno').find((c) => c[0] === 'update');
      expect(update?.[1]).toMatchObject({
        estado: 'recepcionado',
        recepcion_con_novedades: true,
        observacion_recepcion: 'Rayón',
      });
      expect(auditoria).toHaveBeenCalledWith(
        'adm-1',
        'traslado_interno',
        't-1',
        'recepcion',
        { estado: 'en_transito' },
        expect.objectContaining({ con_novedades: true, observacion: 'Rayón' })
      );
    });

    it('should_reject_news_without_description', async () => {
      const res = await TrasladoService.recibirTraslado('t-1', 'adm-1', { conNovedades: true });
      expect(res).toEqual({ success: false, error: 'Describe la novedad con la que llegó el vehículo.' });
      expect(admin.callsTo('traslado_interno')).toHaveLength(0);
    });
  });

  describe('getTrasladosDeSucursal', () => {
    it('should_list_transfers_leaving_or_arriving_at_the_branch', async () => {
      admin.results.traslado_interno = [fila([filaTraslado()])];

      const res = await TrasladoService.getTrasladosDeSucursal(1);

      expect(res).toHaveLength(1);
      expect(admin.callsTo('traslado_interno')).toContainEqual(['or', 'origen_id.eq.1,destino_id.eq.1']);
    });

    it('should_return_empty_without_querying_when_branch_is_not_an_integer', async () => {
      expect(await TrasladoService.getTrasladosDeSucursal(Number.NaN)).toEqual([]);
      expect(admin.callsTo('traslado_interno')).toHaveLength(0);
    });

    it('should_return_empty_when_query_fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      admin.results.traslado_interno = [{ data: null, error: { message: 'x' } }];
      expect(await TrasladoService.getTrasladosDeSucursal(1)).toEqual([]);
    });
  });

  describe('getTrasladosEnTransitoHacia (R13)', () => {
    it('should_filter_in_transit_by_destination_branches', async () => {
      admin.results.traslado_interno = [fila([filaTraslado({ estado: 'en_transito' })])];

      const res = await TrasladoService.getTrasladosEnTransitoHacia([2]);

      expect(res).toHaveLength(1);
      expect(admin.callsTo('traslado_interno')).toContainEqual(['eq', 'estado', 'en_transito']);
      expect(admin.callsTo('traslado_interno')).toContainEqual(['in', 'destino_id', [2]]);
    });

    it('should_return_all_in_transit_for_admin', async () => {
      admin.results.traslado_interno = [fila([])];
      await TrasladoService.getTrasladosEnTransitoHacia(null);
      expect(admin.callsTo('traslado_interno').some((c) => c[0] === 'in')).toBe(false);
    });

    it('should_return_empty_without_querying_when_there_are_no_branches', async () => {
      expect(await TrasladoService.getTrasladosEnTransitoHacia([])).toEqual([]);
      expect(admin.callsTo('traslado_interno')).toHaveLength(0);
    });
  });
});

describe('TrasladoService.crearTrasladosEnLote (R12)', () => {
  const input = { origen_id: 1, destino_id: 2 };

  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should_create_one_transfer_per_vehicle_and_report_skipped_ones', async () => {
    const crear = vi
      .spyOn(TrasladoService, 'crearTraslado')
      .mockResolvedValueOnce({ success: true, traslado: { id: 't-1' } as never })
      .mockResolvedValueOnce({ success: false, error: 'Solo los vehículos disponibles pueden trasladarse.' });

    const res = await TrasladoService.crearTrasladosEnLote(input, ['v1', 'v2', 'v1'], 'log-1');

    expect(crear).toHaveBeenCalledTimes(2);
    expect(crear).toHaveBeenNthCalledWith(1, input, ['v1'], 'log-1');
    expect(crear).toHaveBeenNthCalledWith(2, input, ['v2'], 'log-1');
    expect(res).toEqual({
      success: true,
      creados: [{ vehiculoId: 'v1', trasladoId: 't-1' }],
      omitidos: [{ vehiculoId: 'v2', error: 'Solo los vehículos disponibles pueden trasladarse.' }],
    });
  });

  it('should_not_try_any_transfer_when_selection_or_route_is_invalid', async () => {
    const crear = vi.spyOn(TrasladoService, 'crearTraslado');

    expect((await TrasladoService.crearTrasladosEnLote(input, [], 'log-1')).error).toBe('Selecciona al menos un vehículo para trasladar.');
    expect((await TrasladoService.crearTrasladosEnLote({ ...input, destino_id: 1 }, ['v1'], 'log-1')).error).toBe(
      'El origen y el destino del traslado deben ser distintos.'
    );
    expect(crear).not.toHaveBeenCalled();
  });
});

describe('documentos de traslado (QA #49)', () => {
  const BUCKET = 'solicitud-documentos';

  beforeEach(() => {
    admin.reset();
    vi.clearAllMocks();
  });

  it('should_reject_uploads_when_transfer_is_cancelled', async () => {
    admin.results.traslado_interno = [fila(filaTraslado({ estado: 'cancelado' }))];
    const res = await TrasladoService.subirDocumentos('t-1', 'u-1', [
      { nombre: 'a.png', tipo: 'image/png', tamano: 10, buffer: new ArrayBuffer(10) },
    ]);
    expect(res).toEqual({ success: false, error: 'El traslado está cancelado: ya no admite documentos.' });
  });

  it('should_reject_files_whose_content_does_not_match_the_type', async () => {
    admin.results.traslado_interno = [fila(filaTraslado({ estado: 'recepcionado' }))];
    const res = await TrasladoService.subirDocumentos('t-1', 'u-1', [
      { nombre: 'a.png', tipo: 'image/png', tamano: 4, buffer: new TextEncoder().encode('hola').buffer as ArrayBuffer },
    ]);
    expect(res.success).toBe(false);
    expect(admin.callsTo(BUCKET)).toEqual([]);
  });

  it('should_store_photo_under_traslados_prefix_and_insert_row', async () => {
    admin.results.traslado_interno = [fila(filaTraslado({ estado: 'recepcionado' }))];
    vi.spyOn(SolicitudesService, 'registrarAuditoria').mockResolvedValue(undefined);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).buffer;

    const res = await TrasladoService.subirDocumentos('t-1', 'u-1', [{ nombre: 'foto.png', tipo: 'image/png', tamano: 10, buffer: png }]);

    expect(res).toEqual({ success: true, subidos: 1 });
    const subida = admin.callsTo(BUCKET).find((c) => c[0] === 'upload');
    expect(String(subida?.[1])).toMatch(/^traslados\/t-1\/.+-foto\.png$/);
    const insert = admin.callsTo('traslado_documento').find((c) => c[0] === 'insert');
    expect(insert?.[1]).toMatchObject({ traslado_id: 't-1', nombre_archivo: 'foto.png', subido_por: 'u-1' });
  });

  it('should_sign_previews_only_for_images_and_pdf', async () => {
    admin.results.traslado_documento = [
      fila([
        { id: 'd-1', traslado_id: 't-1', nombre_archivo: 'f.png', tipo_mime: 'image/png', tamano_bytes: 1, ruta_storage: 'traslados/t-1/f.png', subido_por: null, created_at: '', usuario: null },
        { id: 'd-2', traslado_id: 't-1', nombre_archivo: 'x.xls', tipo_mime: 'application/vnd.ms-excel', tamano_bytes: 1, ruta_storage: 'traslados/t-1/x.xls', subido_por: null, created_at: '', usuario: null },
      ]),
    ];
    admin.results[BUCKET] = [fila([{ path: 'traslados/t-1/f.png', signedUrl: 'https://cdn/f', error: null }])];

    expect(await TrasladoService.getURLsVistaPrevia('t-1')).toEqual({ 'd-1': 'https://cdn/f' });
    expect(admin.callsTo(BUCKET)).toContainEqual(['createSignedUrls', ['traslados/t-1/f.png'], 600]);
  });
});
