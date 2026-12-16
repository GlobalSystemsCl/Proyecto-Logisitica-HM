import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DespachoGuia } from '@/types/transportista.types';
import { MAX_LARGO_GUIA, agruparGuias, guiasTexto, errorNumeroGuia, normalizarGuia } from '@/lib/guiaDespacho';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('normalizarGuia', () => {
  it('should_trim_and_collapse_inner_spaces', () => {
    expect(normalizarGuia('  GD  12 345 ')).toBe('GD 12 345');
  });

  it('should_return_empty_for_missing_values', () => {
    expect(normalizarGuia(null)).toBe('');
    expect(normalizarGuia(undefined)).toBe('');
  });
});

describe('errorNumeroGuia', () => {
  it('should_accept_a_guide_number', () => {
    expect(errorNumeroGuia(' GD 123 ')).toBeNull();
    expect(errorNumeroGuia('1'.repeat(MAX_LARGO_GUIA))).toBeNull();
  });

  it('should_reject_missing_or_too_long_guides', () => {
    expect(errorNumeroGuia('  ')).toContain('Indica el número de guía');
    expect(errorNumeroGuia(undefined)).toContain('Indica el número de guía');
    expect(errorNumeroGuia('1'.repeat(MAX_LARGO_GUIA + 1))).toContain('no puede superar');
  });
});

describe('guiasTexto', () => {
  it('should_list_distinct_guides_skipping_empty_ones', () => {
    expect(guiasTexto([{ numero_guia: '1001' }, { numero_guia: '1001' }, { numero_guia: null }, { numero_guia: ' 1002 ' }])).toBe(
      '1001, 1002'
    );
  });

  it('should_return_empty_when_no_vehicle_has_guide', () => {
    expect(guiasTexto([{}, { numero_guia: null }])).toBe('');
  });
});

describe('agruparGuias', () => {
  const d = (id: string, numero: string, empresaId: string): DespachoGuia => ({
    id, numero, empresa: { id: empresaId, nombre: empresaId, rut: '1-9' }, tipo: 'solicitud', entidadId: id, codigo: id,
    vehiculo: null, destino: null, patente: null, conductor: null, fecha: '2026-12-15', anulada: false,
  });

  it('should_list_every_company_once_when_a_guide_is_shared', () => {
    const r = agruparGuias([d('1', 'G-1', 'a'), d('2', 'g-1 ', 'b'), d('3', 'G-1', 'a'), d('4', 'G-2', 'a')]);
    expect(r.map((g) => g.numero)).toEqual(['G-1', 'G-2']);
    expect(r[0].empresas.map((e) => e.id)).toEqual(['a', 'b']);
    expect(r[0].despachos).toHaveLength(3);
  });

  it('should_return_empty_when_there_are_no_dispatches', () => {
    expect(agruparGuias([])).toEqual([]);
  });
});
