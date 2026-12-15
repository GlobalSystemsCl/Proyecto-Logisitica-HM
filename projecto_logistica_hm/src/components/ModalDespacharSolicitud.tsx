'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Truck, X } from 'lucide-react';
import SelectorTransporteEmpresa from '@/components/SelectorTransporteEmpresa';
import { MAX_LARGO_GUIA, errorNumeroGuia, normalizarGuia } from '@/lib/guiaDespacho';
import { errorAsignacionTransporte } from '@/lib/transporte';
import type { AsignacionTransporte, DatosDespacho, EmpresaTransporte } from '@/types/transportista.types';

interface Props {
  titulo: string;
  /** Vehículo que sale: chasis y marca/modelo (las solicitudes antiguas pueden tener más de uno). */
  vehiculos: string[];
  empresas: EmpresaTransporte[];
  onEmpresasCambiadas: (empresas: EmpresaTransporte[]) => void;
  onCancelar: () => void;
  /** Devuelve el error para mostrarlo, o `null` si se despachó. */
  onConfirmar: (datos: DatosDespacho) => Promise<string | null>;
}

/**
 * Despachar una solicitud: recién al salir se sabe en qué guía y camión va
 * (2026-12-15). Pide, en orden, el número de guía, la empresa de transporte
 * (por nombre o RUT), la patente y el conductor. Todo es obligatorio.
 */
export default function ModalDespacharSolicitud({ titulo, vehiculos, empresas, onEmpresasCambiadas, onCancelar, onConfirmar }: Props) {
  const [guia, setGuia] = useState('');
  const [transporte, setTransporte] = useState<AsignacionTransporte | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const errorDatos = errorNumeroGuia(guia) ?? errorAsignacionTransporte(empresas, transporte);
    setError(errorDatos);
    if (errorDatos) return;
    setEnviando(true);
    try {
      setError(await onConfirmar({ numeroGuia: normalizarGuia(guia), transporte }));
    } finally {
      setEnviando(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-despacho" className="bg-white border border-neutral-200 rounded-2xl w-full max-w-lg shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between p-5 border-b border-neutral-200">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-600 flex items-center justify-center text-white">
              <Truck className="w-4 h-4" />
            </div>
            <div>
              <h2 id="titulo-despacho" className="text-base font-bold text-neutral-900">{titulo}</h2>
              {vehiculos.map((v) => (
                <p key={v} className="text-xs text-neutral-500 break-words">{v}</p>
              ))}
            </div>
          </div>
          <button type="button" onClick={onCancelar} aria-label="Cerrar" className="text-neutral-400 hover:text-neutral-900 p-1 rounded-lg hover:bg-neutral-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={enviar} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="despacho-guia" className="block text-xs font-semibold text-neutral-600 uppercase tracking-wider">
              1. Número de guía *
            </label>
            <input
              id="despacho-guia"
              value={guia}
              onChange={(e) => setGuia(e.target.value)}
              maxLength={MAX_LARGO_GUIA}
              placeholder="N° de guía de despacho"
              autoComplete="off"
              autoFocus
              className="w-full rounded-xl border border-neutral-300 p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
            />
          </div>

          <SelectorTransporteEmpresa
            empresas={empresas}
            valor={transporte}
            onCambiar={setTransporte}
            onEmpresasCambiadas={onEmpresasCambiadas}
            conductorObligatorio
            primerPaso={2}
          />

          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-neutral-200">
            <button type="button" onClick={onCancelar} disabled={enviando} className="px-4 py-2 text-sm font-semibold text-neutral-600 hover:text-neutral-900 rounded-xl hover:bg-neutral-100 cursor-pointer">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={enviando}
              className="px-5 py-2 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl disabled:opacity-50 cursor-pointer inline-flex items-center gap-2"
            >
              {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Truck className="w-4 h-4" />}
              Despachar
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
