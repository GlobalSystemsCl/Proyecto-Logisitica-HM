import { describe, expect, it } from 'vitest';
import { mensajeVehiculoOcupado } from '@/lib/vehiculoOcupado';

const VIN = 'LB3G43S71TX401167';

describe('mensajeVehiculoOcupado', () => {
  it('should_include_request_vin_model_and_admin_emails', () => {
    const m = mensajeVehiculoOcupado(
      { chasis: VIN, marca: 'BAIC', modelo: 'X35', solicitud_ocupante: '135-4' },
      ['admin1@empresa.cl', ' admin2@empresa.cl ']
    );
    expect(m).toContain('Este vehículo está en una solicitud. Si necesitas utilizarlo con urgencia, contacta a un administrador del sistema.');
    expect(m).toContain('ID de solicitud: 135-4');
    expect(m).toContain(`VIN del vehículo: ${VIN} · BAIC X35`);
    expect(m).toContain('Administrador: admin1@empresa.cl, admin2@empresa.cl');
  });

  it('should_use_fallback_texts_when_request_model_or_admins_are_missing', () => {
    const m = mensajeVehiculoOcupado({ chasis: VIN, solicitud_ocupante: null }, ['', '  ']);
    expect(m).toContain('ID de solicitud: no disponible');
    expect(m).toContain(`VIN del vehículo: ${VIN}\n`);
    expect(m).toContain('Administrador: no hay administradores activos');
  });
});
