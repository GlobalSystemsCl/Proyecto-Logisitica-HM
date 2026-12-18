'use client';

import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { descargarLibro } from '@/lib/excel';
import { hoyISO } from '@/lib/fechas';
import { crearExportacionInventario, type SucursalPlantilla, type VehiculoExportacion } from '@/lib/plantillaUbicacion';

interface Props {
  vehiculos: VehiculoExportacion[];
  sucursales: SucursalPlantilla[];
  /** Avisa si no se pudo generar el archivo. */
  onError: (mensaje: string) => void;
}

/**
 * Botón "Exportar" (2026-12-18): descarga el inventario completo en el formato
 * de la plantilla de ubicaciones, con la ID Sucursal actual de cada vehículo.
 * El archivo se puede volver a subir en "Ubicación por Excel".
 */
export default function ExportarInventario({ vehiculos, sucursales, onError }: Props) {
  const [exportando, setExportando] = useState(false);

  async function exportar() {
    setExportando(true);
    try {
      const libro = await crearExportacionInventario(vehiculos, sucursales);
      await descargarLibro(`inventario_vehiculos_${hoyISO()}.xlsx`, libro);
    } catch {
      onError('No se pudo generar el archivo de exportación.');
    } finally {
      setExportando(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void exportar()}
      disabled={exportando || vehiculos.length === 0}
      title="Descarga todos los vehículos con su ID Sucursal actual. Se puede volver a subir en Ubicación por Excel."
      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-neutral-300 text-neutral-900 text-sm font-semibold rounded-xl transition-all hover:bg-neutral-50 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {exportando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
      <span>{exportando ? 'Exportando...' : 'Exportar'}</span>
    </button>
  );
}
