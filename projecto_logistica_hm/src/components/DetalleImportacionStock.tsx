'use client';

import { useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { crearLibroExcel, descargarLibro } from '@/lib/excel';
import { hoyISO } from '@/lib/fechas';
import {
  CATEGORIAS_IMPORTACION,
  contarPorCategoria,
  ENCABEZADOS_DETALLE_IMPORTACION,
  ETIQUETA_CATEGORIA_IMPORTACION,
  filasDeCategoria,
  filasExcelDetalleImportacion,
  type CategoriaImportacion,
  type FilaDetalleImportacion,
} from '@/lib/detalleImportacion';

interface Props {
  detalle: FilaDetalleImportacion[];
}

const COLOR_CATEGORIA: Record<CategoriaImportacion, string> = {
  importado: 'text-green-700',
  duplicado: 'text-amber-700',
  error: 'text-red-700',
  no_importado: 'text-red-700',
};

/**
 * Detalle de "Importar Stock" (2026-12-18): pestañas por resultado (importados,
 * duplicados, con error, no importados) con una tabla con scroll y la descarga
 * del detalle completo en Excel.
 */
export default function DetalleImportacionStock({ detalle }: Props) {
  const conteo = useMemo(() => contarPorCategoria(detalle), [detalle]);
  const [categoria, setCategoria] = useState<CategoriaImportacion>(
    () => CATEGORIAS_IMPORTACION.find((c) => conteo[c] > 0) ?? 'importado',
  );
  const [descargando, setDescargando] = useState(false);
  const filas = useMemo(() => filasDeCategoria(detalle, categoria), [detalle, categoria]);

  async function descargar() {
    setDescargando(true);
    try {
      const libro = await crearLibroExcel(
        [{ nombre: 'Detalle', filas: filasExcelDetalleImportacion(detalle), encabezados: ENCABEZADOS_DETALLE_IMPORTACION }],
        null,
      );
      await descargarLibro(`detalle_importacion_${hoyISO()}.xlsx`, libro);
    } finally {
      setDescargando(false);
    }
  }

  return (
    <div className="mt-4 text-left space-y-2">
      <div role="tablist" className="flex flex-wrap gap-1.5">
        {CATEGORIAS_IMPORTACION.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={categoria === c}
            onClick={() => setCategoria(c)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
              categoria === c
                ? 'bg-neutral-900 border-neutral-900 text-white'
                : 'bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            {ETIQUETA_CATEGORIA_IMPORTACION[c]}: {conteo[c]}
          </button>
        ))}
      </div>

      <div className="max-h-72 overflow-auto border border-neutral-200 rounded-xl">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-neutral-100 text-neutral-600">
            <tr>
              <th className="px-2 py-1.5 text-left font-semibold">Fila</th>
              <th className="px-2 py-1.5 text-left font-semibold">VIN/Chasis</th>
              <th className="px-2 py-1.5 text-left font-semibold">Marca</th>
              <th className="px-2 py-1.5 text-left font-semibold">Modelo</th>
              <th className="px-2 py-1.5 text-left font-semibold">Ubicación</th>
              <th className="px-2 py-1.5 text-left font-semibold">Motivo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {filas.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-2 py-4 text-center text-neutral-500">
                  No hay filas en {ETIQUETA_CATEGORIA_IMPORTACION[categoria].toLowerCase()}.
                </td>
              </tr>
            ) : (
              filas.map((f, i) => (
                <tr key={`${f.fila}-${i}`}>
                  <td className="px-2 py-1 text-neutral-500">{f.fila}</td>
                  <td className="px-2 py-1 font-mono text-neutral-900 break-all">{f.chasis || '—'}</td>
                  <td className="px-2 py-1">{f.marca || '—'}</td>
                  <td className="px-2 py-1">{f.modelo || '—'}</td>
                  <td className="px-2 py-1">{f.ubicacion || '—'}</td>
                  <td className={`px-2 py-1 ${COLOR_CATEGORIA[f.categoria]}`}>{f.motivo || '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <button
        type="button"
        onClick={() => void descargar()}
        disabled={descargando || detalle.length === 0}
        className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold bg-white border border-neutral-300 rounded-xl hover:bg-neutral-50 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {descargando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
        Descargar detalle (.xlsx)
      </button>
    </div>
  );
}
