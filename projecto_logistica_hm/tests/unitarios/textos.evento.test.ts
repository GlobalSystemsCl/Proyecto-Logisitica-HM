import { describe, expect, it } from 'vitest';
import { etiquetaEstadoEvento } from '@/lib/textos';

describe('etiquetaEstadoEvento', () => {
  it('should_rename_final_states_only_for_events', () => {
    expect(etiquetaEstadoEvento('evento', 'entregada')).toBe('En el evento');
    expect(etiquetaEstadoEvento('evento', 'finalizada')).toBe('Regresó del evento');
    expect(etiquetaEstadoEvento('evento', 'en_transito')).toBeNull();
    expect(etiquetaEstadoEvento('venta', 'entregada')).toBeNull();
  });
});
