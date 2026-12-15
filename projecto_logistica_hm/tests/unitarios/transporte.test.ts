import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buscarCamion,
  buscarEmpresasPorRut,
  camionesDeEmpresa,
  conductoresDeEmpresa,
  coincideEmpresa,
  coincideTransporte,
  empresasParaProgramar,
  conductorAlCambiarCamion,
  errorAsignacionTransporte,
  filtrarEmpresas,
  textoTransporte,
} from '@/lib/transporte';
import type { EmpresaTransporte } from '@/types/transportista.types';

function empresa(overrides: Partial<EmpresaTransporte> = {}): EmpresaTransporte {
  return {
    id: 'e-1',
    nombre: 'Transportes Sur',
    rut: '76543210-3',
    activo: true,
    camiones: [{ id: 'c-1', patente: 'ABCD12', transportista_id: 'e-1', conductor_nombre: 'Pedro Soto', activo: true }],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('coincideEmpresa', () => {
  it('should_match_everything_when_search_is_empty', () => {
    expect(coincideEmpresa(empresa(), '  ')).toBe(true);
  });

  it('should_match_by_company_name_rut_plate_or_driver', () => {
    expect(coincideEmpresa(empresa(), 'sur')).toBe(true);
    expect(coincideEmpresa(empresa(), '76.543.210-3')).toBe(true);
    expect(coincideEmpresa(empresa(), 'abcd-12')).toBe(true);
    expect(coincideEmpresa(empresa(), 'pedro')).toBe(true);
  });

  it('should_not_match_unrelated_text', () => {
    expect(coincideEmpresa(empresa(), 'norte')).toBe(false);
    expect(coincideEmpresa(empresa(), 'ZZZZ99')).toBe(false);
  });
});

describe('filtrarEmpresas', () => {
  it('should_hide_inactive_companies_only_when_requested', () => {
    const lista = [empresa(), empresa({ id: 'e-2', nombre: 'Transportes Norte', activo: false, camiones: [] })];
    expect(filtrarEmpresas(lista, 'transportes').map((e) => e.id)).toEqual(['e-1', 'e-2']);
    expect(filtrarEmpresas(lista, 'transportes', true).map((e) => e.id)).toEqual(['e-1']);
  });
});

describe('empresasParaProgramar', () => {
  it('should_keep_active_companies_with_only_active_trucks', () => {
    const lista = [
      empresa({
        camiones: [
          { id: 'c-1', patente: 'ABCD12', transportista_id: 'e-1', conductor_nombre: null, activo: true },
          { id: 'c-2', patente: 'WXYZ99', transportista_id: 'e-1', conductor_nombre: null, activo: false },
        ],
      }),
      empresa({ id: 'e-2', activo: false }),
    ];
    const res = empresasParaProgramar(lista);
    expect(res.map((e) => e.id)).toEqual(['e-1']);
    expect(res[0].camiones.map((c) => c.id)).toEqual(['c-1']);
  });
});

describe('buscarCamion', () => {
  it('should_find_truck_and_company_by_plate_with_or_without_dash', () => {
    expect(buscarCamion([empresa()], 'abcd-12')?.camion.id).toBe('c-1');
    expect(buscarCamion([empresa()], 'abcd-12')?.empresa.id).toBe('e-1');
  });

  it('should_return_null_when_plate_is_unknown_or_empty', () => {
    expect(buscarCamion([empresa()], 'ZZZZ99')).toBeNull();
    expect(buscarCamion([empresa()], '')).toBeNull();
  });
});

describe('textoTransporte', () => {
  const transportista = { id: 'e-1', nombre: 'Transportes Sur', rut: '76543210-3' };

  it('should_join_plate_driver_and_company_with_rut', () => {
    expect(textoTransporte({ transportista, patente_camion: 'ABCD12', conductor_nombre: 'Pedro' })).toBe(
      'ABCD-12 · Pedro · Transportes Sur (76.543.210-3)'
    );
  });

  it('should_show_only_company_for_old_trips_and_empty_without_data', () => {
    expect(textoTransporte({ transportista })).toBe('Transportes Sur (76.543.210-3)');
    expect(textoTransporte({ transportista: null })).toBe('');
  });
});

describe('coincideTransporte', () => {
  const d = { transportista: { id: 'e-1', nombre: 'Sur', rut: '76543210-3' }, patente_camion: 'ABCD12' };

  it('should_match_by_plate_or_company_rut', () => {
    expect(coincideTransporte(d, 'abcd-12')).toBe(true);
    expect(coincideTransporte(d, '76.543')).toBe(true);
    expect(coincideTransporte(d, '')).toBe(true);
  });

  it('should_not_match_other_plates_or_ruts', () => {
    expect(coincideTransporte(d, 'ZZZZ99')).toBe(false);
    expect(coincideTransporte(d, '11.111.111-1')).toBe(false);
  });
});

describe('errorAsignacionTransporte', () => {
  const valor = (o: { patente?: string | null; conductorNombre?: string | null; transportistaId?: string } = {}) => ({
    transportistaId: 'e-1',
    patente: null,
    conductorNombre: null,
    ...o,
  });

  it('should_require_a_listed_company', () => {
    expect(errorAsignacionTransporte([empresa()], null)).toBe('Elige la empresa de transporte.');
    expect(errorAsignacionTransporte([empresa()], valor({ transportistaId: 'otra' }))).toBe('Elige la empresa de transporte.');
  });

  it('should_accept_company_without_plate_or_driver', () => {
    expect(errorAsignacionTransporte([empresa()], valor())).toBeNull();
    expect(errorAsignacionTransporte([empresa()], valor({ patente: ' ', conductorNombre: '' }))).toBeNull();
    expect(errorAsignacionTransporte([empresa()], valor({ patente: 'abcd-12' }))).toBeNull();
  });

  it('should_reject_invalid_or_unregistered_plate_when_one_is_written', () => {
    expect(errorAsignacionTransporte([empresa()], valor({ patente: 'ZZZZ99' }))).toContain('no está registrada');
    expect(errorAsignacionTransporte([empresa()], valor({ patente: '12' }))).not.toBeNull();
  });
});

describe('conductorAlCambiarCamion', () => {
  const e = empresa();
  e.camiones = [
    { id: 'c-1', patente: 'ABCD12', transportista_id: 'e-1', conductor_nombre: 'Pedro Soto', activo: true },
    { id: 'c-2', patente: 'WXYZ98', transportista_id: 'e-1', conductor_nombre: null, activo: true },
  ];

  it('should_propose_habitual_driver_when_none_was_chosen', () => {
    expect(conductorAlCambiarCamion(e, { patente: null, conductorNombre: null }, 'ABCD-12')).toBe('Pedro Soto');
  });

  it('should_keep_driver_chosen_by_hand', () => {
    expect(conductorAlCambiarCamion(e, { patente: null, conductorNombre: 'Ana Paz' }, 'ABCD12')).toBe('Ana Paz');
  });

  it('should_drop_previous_habitual_driver_when_truck_changes_or_is_cleared', () => {
    const actual = { patente: 'ABCD-12', conductorNombre: 'Pedro Soto' };
    expect(conductorAlCambiarCamion(e, actual, 'WXYZ98')).toBeNull();
    expect(conductorAlCambiarCamion(e, actual, '')).toBeNull();
  });
});

describe('buscarEmpresasPorRut', () => {
  const empresas = [empresa(), empresa({ id: 'e-2', nombre: 'Fletes Norte', rut: '12345678-5', camiones: [] })];

  it('should_find_company_by_rut_with_or_without_dots_and_dash', () => {
    expect(buscarEmpresasPorRut(empresas, '76.543.210-3').map((e) => e.id)).toEqual(['e-1']);
    expect(buscarEmpresasPorRut(empresas, '12345').map((e) => e.id)).toEqual(['e-2']);
  });

  it('should_find_company_by_name_ignoring_case', () => {
    expect(buscarEmpresasPorRut(empresas, 'fletes').map((e) => e.id)).toEqual(['e-2']);
  });

  it('should_return_nothing_when_search_is_empty_or_unmatched', () => {
    expect(buscarEmpresasPorRut(empresas, '  ')).toEqual([]);
    expect(buscarEmpresasPorRut(empresas, '99999999')).toEqual([]);
  });
});

describe('camionesDeEmpresa', () => {
  const e = empresa({
    camiones: [
      { id: 'c-1', patente: 'ABCD12', transportista_id: 'e-1', conductor_nombre: 'Pedro Soto', activo: true },
      { id: 'c-2', patente: 'WXYZ98', transportista_id: 'e-1', conductor_nombre: null, activo: true },
    ],
  });

  it('should_list_all_trucks_when_search_is_empty', () => {
    expect(camionesDeEmpresa(e, '').map((c) => c.id)).toEqual(['c-1', 'c-2']);
  });

  it('should_filter_by_plate_with_or_without_dash', () => {
    expect(camionesDeEmpresa(e, 'wx-yz').map((c) => c.id)).toEqual(['c-2']);
    expect(camionesDeEmpresa(e, 'QQ')).toEqual([]);
  });
});

describe('conductoresDeEmpresa', () => {
  it('should_list_distinct_habitual_drivers_sorted', () => {
    const e = empresa({
      camiones: [
        { id: 'c-1', patente: 'ABCD12', transportista_id: 'e-1', conductor_nombre: 'Pedro Soto', activo: true },
        { id: 'c-2', patente: 'BCDE23', transportista_id: 'e-1', conductor_nombre: ' pedro  soto ', activo: true },
        { id: 'c-3', patente: 'CDEF34', transportista_id: 'e-1', conductor_nombre: 'Ana Paz', activo: true },
        { id: 'c-4', patente: 'DEFG45', transportista_id: 'e-1', conductor_nombre: null, activo: true },
      ],
    });
    expect(conductoresDeEmpresa(e)).toEqual(['Ana Paz', 'Pedro Soto']);
  });

  it('should_return_empty_when_company_has_no_drivers', () => {
    expect(conductoresDeEmpresa(empresa({ camiones: [] }))).toEqual([]);
  });
});
