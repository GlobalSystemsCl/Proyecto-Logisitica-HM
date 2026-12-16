'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Building2, FileText, Loader2, Search, X } from 'lucide-react';
import { buscarGuiasAction } from '@/app/actions/transportistas.actions';
import AbrirSolicitudDetalle from '@/components/AbrirSolicitudDetalle';
import { agruparGuias, MAX_LARGO_GUIA } from '@/lib/guiaDespacho';
import { formatFecha } from '@/lib/fechas';
import { formatearPatente } from '@/lib/patente';
import { formatearRut } from '@/lib/rut';
import type { DespachoGuia, ResultadoGuias } from '@/types/transportista.types';

const INPUT = 'w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900';

/** Un vehículo que viajó con la guía: su solicitud o traslado, camión y fecha. */
function FilaDespacho({ d }: { d: DespachoGuia }) {
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm ${d.anulada ? 'opacity-60' : ''}`}>
      {d.tipo === 'solicitud' ? (
        <AbrirSolicitudDetalle solicitudId={d.entidadId} className="font-mono text-xs font-bold text-neutral-900">
          {d.codigo}
        </AbrirSolicitudDetalle>
      ) : (
        <Link
          href={`/solicitudes/traslados?traslado=${encodeURIComponent(d.entidadId)}`}
          className="font-mono text-xs font-bold text-neutral-900 underline decoration-dotted underline-offset-2"
        >
          {d.codigo}
        </Link>
      )}
      <span className="text-neutral-900">{d.vehiculo ?? 'Sin vehículo'}</span>
      {d.destino && <span className="text-xs text-neutral-500">→ {d.destino}</span>}
      <span className="text-xs text-neutral-500">
        {formatFecha(d.fecha)}
        {d.patente ? ` · ${formatearPatente(d.patente)}` : ''}
        {d.conductor ? ` · ${d.conductor}` : ''}
      </span>
      {d.anulada && (
        <span className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-full px-2 py-0.5">
          Anulada: despacho revertido
        </span>
      )}
    </li>
  );
}

function AvisoLimite({ hayMas }: { hayMas: boolean }) {
  if (!hayMas) return null;
  return <p className="text-xs text-neutral-500">Se muestran los despachos más recientes. Busca por número de guía para ver los demás.</p>;
}

/**
 * Buscador por número de guía: qué empresas la usaron y qué vehículos llevó.
 * La búsqueda la controla la pantalla para abrir una guía desde su empresa.
 */
export function BuscadorGuias({
  termino,
  onTermino,
  onBuscar,
  onLimpiar,
  buscando,
  resultado,
}: {
  termino: string;
  onTermino: (valor: string) => void;
  onBuscar: () => void;
  onLimpiar: () => void;
  buscando: boolean;
  resultado: ResultadoGuias | null;
}) {
  const guias = resultado?.success ? agruparGuias(resultado.despachos) : [];
  return (
    <section className="bg-white border border-neutral-200 rounded-2xl p-4 space-y-3" aria-label="Buscar por número de guía">
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          onBuscar();
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <div className="relative flex-1">
          <FileText className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
          <input
            value={termino}
            onChange={(e) => onTermino(e.target.value)}
            maxLength={MAX_LARGO_GUIA}
            placeholder="Buscar por número de guía"
            aria-label="Número de guía"
            className={`${INPUT} pl-10`}
          />
        </div>
        <button
          type="submit"
          disabled={buscando || !termino.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-neutral-900 hover:bg-neutral-700 rounded-xl disabled:opacity-50 cursor-pointer"
        >
          {buscando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Buscar guía
        </button>
        {resultado && (
          <button
            type="button"
            onClick={onLimpiar}
            className="inline-flex items-center justify-center gap-1 px-3 py-2 text-sm font-semibold text-neutral-600 hover:bg-neutral-100 rounded-xl cursor-pointer"
          >
            <X className="w-4 h-4" /> Limpiar
          </button>
        )}
      </form>

      <div role="status" className="space-y-3">
        {resultado && !resultado.success && <p className="text-sm text-red-700">{resultado.error}</p>}
        {resultado?.success && guias.length === 0 && <p className="text-sm text-neutral-500">Ninguna guía coincide con ese número.</p>}
        {guias.map((g) => (
          <article key={g.numero} className="border border-neutral-200 rounded-xl p-3 space-y-2">
            <h3 className="text-sm font-bold text-neutral-900">
              Guía {g.numero}
              <span className="ml-2 text-xs font-normal text-neutral-500">
                {g.empresas.length} empresa(s) · {g.despachos.length} despacho(s)
              </span>
            </h3>
            {g.empresas.map((e) => (
              <div key={e.id}>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
                  <Building2 className="w-3.5 h-3.5" /> {e.nombre} · RUT {formatearRut(e.rut)}
                </p>
                <ul className="pl-5 divide-y divide-neutral-100">
                  {g.despachos.filter((d) => d.empresa.id === e.id).map((d) => <FilaDespacho key={d.id} d={d} />)}
                </ul>
              </div>
            ))}
          </article>
        ))}
        {resultado?.success && <AvisoLimite hayMas={resultado.hayMas} />}
      </div>
    </section>
  );
}

/** Guías de una empresa; se cargan al abrir la lista. */
export function GuiasDeEmpresa({ empresaId, onVerGuia }: { empresaId: string; onVerGuia: (numero: string) => void }) {
  const [abierta, setAbierta] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoGuias | null>(null);

  async function alternar() {
    if (abierta) {
      setAbierta(false);
      return;
    }
    setAbierta(true);
    setCargando(true);
    try {
      setResultado(await buscarGuiasAction({ transportistaId: empresaId }));
    } catch {
      setResultado({ success: false, error: 'No se pudieron cargar las guías. Inténtalo de nuevo.' });
    } finally {
      setCargando(false);
    }
  }

  const guias = resultado?.success ? agruparGuias(resultado.despachos) : [];
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={alternar}
        aria-expanded={abierta}
        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg text-neutral-700 border border-neutral-300 hover:bg-neutral-100 cursor-pointer"
      >
        {cargando ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />}
        {abierta ? 'Ocultar guías' : 'Ver guías'}
      </button>
      {abierta && !cargando && resultado && (
        <div className="border border-neutral-200 rounded-xl p-3 space-y-3">
          {!resultado.success && <p className="text-sm text-red-700">{resultado.error}</p>}
          {resultado.success && guias.length === 0 && <p className="text-sm text-neutral-500">Esta empresa aún no tiene guías.</p>}
          {guias.map((g) => (
            <div key={g.numero}>
              <button
                type="button"
                onClick={() => onVerGuia(g.numero)}
                title="Ver todas las empresas y vehículos de esta guía"
                className="text-xs font-bold text-neutral-900 hover:underline cursor-pointer"
              >
                Guía {g.numero}
              </button>
              <ul className="pl-3 divide-y divide-neutral-100">
                {g.despachos.map((d) => <FilaDespacho key={d.id} d={d} />)}
              </ul>
            </div>
          ))}
          {resultado.success && <AvisoLimite hayMas={resultado.hayMas} />}
        </div>
      )}
    </div>
  );
}
