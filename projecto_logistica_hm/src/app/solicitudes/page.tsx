import { AuthService } from '@/services/auth.service';
import { SucursalesService } from '@/services/sucursales.service';
import { SolicitudesService } from '@/services/solicitudes.service';
import { OrganizacionService } from '@/services/organizacion.service';
import { redirect } from 'next/navigation';
import SolicitudesClient from './SolicitudesClient';
import { grupoInicialSolicitudes } from '@/lib/filtroSolicitudes';

export const dynamic = 'force-dynamic';

export default async function SolicitudesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { grupo, solicitud } = await searchParams;
  // Desde una notificación: abre el detalle de esa solicitud.
  const solicitudInicialId = typeof solicitud === 'string' ? solicitud : null;

  const profile = await AuthService.getCurrentUserProfile();

  if (!profile) {
    redirect('/login');
  }

  const grupoInicial = grupoInicialSolicitudes(grupo, profile.rol);

  const sucursalesAsignadas = await OrganizacionService.getUserAssignedBranches(profile.id);
  const [solicitudes, sucursales, vehiculos, correosAdministradores] = await Promise.all([
    SolicitudesService.getSolicitudesFiltradas(profile.id, profile.rol),
    SucursalesService.getSucursales(),
    SolicitudesService.getVehiculosInventario(),
    SolicitudesService.getCorreosAdministradores(),
  ]);

  return (
    <SolicitudesClient
      key={`${grupoInicial}-${solicitudInicialId ?? ''}`}
      solicitudes={solicitudes}
      sucursales={sucursales}
      sucursales_asignadas={sucursalesAsignadas}
      grupoInicial={grupoInicial}
      solicitudInicialId={solicitudInicialId}
      vehiculos={vehiculos}
      correosAdministradores={correosAdministradores}
      viewer={{
        id: profile.id,
        nombre: profile.nombre,
        apellido: profile.apellido,
        rol: profile.rol,
        sucursal_id: profile.sucursal_id ?? null,
      }}
    />
  );
}