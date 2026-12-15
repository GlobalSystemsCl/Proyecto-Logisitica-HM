'use client';

import { useId, useState } from 'react';
import { Building2, Loader2, Plus, Search, Truck, X } from 'lucide-react';
import { crearCamionAction, crearTransportistaAction } from '@/app/actions/transportistas.actions';
import { formatearPatente, normalizarPatente, validarPatente } from '@/lib/patente';
import { formatearRut, validarRut } from '@/lib/rut';
import { buscarEmpresasPorRut, camionesDeEmpresa, conductoresDeEmpresa } from '@/lib/transporte';
import type { AsignacionTransporte, EmpresaTransporte } from '@/types/transportista.types';

interface Props {
  /** Empresas activas con sus camiones activos (`empresasParaProgramar`). */
  empresas: EmpresaTransporte[];
  valor: AsignacionTransporte | null;
  onCambiar: (valor: AsignacionTransporte | null) => void;
  /** Se llama con la lista actualizada al registrar una empresa o un camión aquí mismo. */
  onEmpresasCambiadas: (empresas: EmpresaTransporte[]) => void;
  /** Despacho de solicitudes: hay que indicar el conductor (se puede escribir uno que no esté en la lista). */
  conductorObligatorio?: boolean;
  /** Número con que parte la lista de pasos, si el formulario tiene otros antes. */
  primerPaso?: number;
}

/** Opción de la lista de conductores para escribir otro nombre. */
const OTRO_CONDUCTOR = '__otro__';

const INPUT = 'w-full rounded-xl border border-neutral-300 p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900';
const ETIQUETA = 'block text-xs font-semibold text-neutral-600 uppercase tracking-wider';
const LISTA = 'absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-xl border border-neutral-200 bg-white shadow-lg py-1';
const OPCION = 'w-full text-left px-3 py-2 hover:bg-neutral-50 cursor-pointer flex items-start gap-2';

/**
 * Transporte de un despacho o de un traslado interno, en tres pasos: 1) la
 * empresa, buscada por nombre o RUT; 2) el camión de esa empresa, por patente;
 * 3) el conductor, elegido de los habituales de los camiones de la empresa. Si la
 * empresa o la patente no están registradas, se registran aquí mismo.
 */
export default function SelectorTransporteEmpresa({
  empresas,
  valor,
  onCambiar,
  onEmpresasCambiadas,
  conductorObligatorio = false,
  primerPaso = 1,
}: Props) {
  const id = useId();
  const [empresaId, setEmpresaId] = useState<string | null>(() => {
    const p = normalizarPatente(valor?.patente ?? '');
    return empresas.find((e) => e.camiones.some((c) => c.patente === p))?.id ?? null;
  });
  const empresa = empresas.find((e) => e.id === empresaId) ?? null;

  const [busquedaRut, setBusquedaRut] = useState('');
  const [listaEmpresas, setListaEmpresas] = useState(false);
  const sugerenciasEmpresa = empresa ? [] : buscarEmpresasPorRut(empresas, busquedaRut);

  const patente = valor?.patente ?? '';
  const camionElegido = empresa?.camiones.find((c) => c.patente === normalizarPatente(patente)) ?? null;
  const [listaCamiones, setListaCamiones] = useState(false);
  const sugerenciasCamion = empresa && !camionElegido ? camionesDeEmpresa(empresa, patente) : [];
  const conductores = empresa ? conductoresDeEmpresa(empresa) : [];
  const [otroConductor, setOtroConductor] = useState(false);
  // Sin conductores registrados no hay lista que mostrar: se escribe directo.
  const escribirConductor = conductorObligatorio && (otroConductor || conductores.length === 0);

  const [nuevaEmpresa, setNuevaEmpresa] = useState({ nombre: '', rut: '' });
  const [conductorCamionNuevo, setConductorCamionNuevo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  function elegirEmpresa(e: EmpresaTransporte | null) {
    setEmpresaId(e?.id ?? null);
    setBusquedaRut('');
    setListaEmpresas(false);
    setError(null);
    setOtroConductor(false);
    onCambiar(null);
  }

  function elegirCamion(patenteCamion: string, conductorHabitual: string | null) {
    onCambiar({ patente: formatearPatente(patenteCamion), conductorNombre: conductorHabitual });
    setOtroConductor(false);
    setListaCamiones(false);
  }

  async function registrarEmpresa() {
    setError(null);
    // Lo buscado en el paso 1 se propone como RUT o como nombre.
    const rut = nuevaEmpresa.rut.trim() || (buscaPorRut ? busquedaRut.trim() : '');
    const nombre = nuevaEmpresa.nombre.trim() || (buscaPorRut ? '' : busquedaRut.trim());
    if (!validarRut(rut)) {
      setError('El RUT de la empresa no es válido. Revisa el dígito verificador.');
      return;
    }
    setGuardando(true);
    try {
      const res = await crearTransportistaAction(nombre, rut);
      if (!res.success || !('transportista' in res) || !res.transportista) {
        setError(res.error ?? 'No se pudo registrar la empresa.');
        return;
      }
      onEmpresasCambiadas([...empresas, { ...res.transportista, camiones: [] }]);
      setEmpresaId(res.transportista.id);
      setNuevaEmpresa({ nombre: '', rut: '' });
      setBusquedaRut('');
      onCambiar(null);
    } finally {
      setGuardando(false);
    }
  }

  async function registrarCamion() {
    if (!empresa) return;
    setError(null);
    setGuardando(true);
    try {
      const res = await crearCamionAction(empresa.id, patente, conductorCamionNuevo || null);
      if (!res.success || !('camion' in res) || !res.camion) {
        setError(res.error ?? 'No se pudo registrar el camión.');
        return;
      }
      const camion = res.camion;
      onEmpresasCambiadas(empresas.map((e) => (e.id === empresa.id ? { ...e, camiones: [...e.camiones, camion] } : e)));
      onCambiar({ patente: formatearPatente(camion.patente), conductorNombre: camion.conductor_nombre });
      setConductorCamionNuevo('');
    } finally {
      setGuardando(false);
    }
  }

  const buscaPorRut = /^[\d.\-\s]+k?$/i.test(busquedaRut.trim());
  const busquedaCompleta = buscaPorRut ? busquedaRut.replace(/[^0-9kK]/g, '').length >= 7 : busquedaRut.trim().length >= 3;
  const ofrecerEmpresaNueva = !empresa && busquedaCompleta && sugerenciasEmpresa.length === 0;
  const ofrecerCamionNuevo =
    empresa && !camionElegido && normalizarPatente(patente) && sugerenciasCamion.length === 0 && !validarPatente(patente);

  return (
    <div className="space-y-3">
      {/* 1. Empresa por RUT */}
      <div className="space-y-1.5">
        <label htmlFor={`${id}-rut`} className={ETIQUETA}>
          {primerPaso}. Empresa de transporte *
        </label>
        {empresa ? (
          <div className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-2.5 text-sm">
            <Building2 className="w-4 h-4 text-neutral-400 shrink-0" />
            <span className="flex-1 min-w-0 truncate">
              <span className="font-semibold">{empresa.nombre}</span> · RUT {formatearRut(empresa.rut)}
            </span>
            <button
              type="button"
              onClick={() => elegirEmpresa(null)}
              className="p-1 rounded-lg text-neutral-500 hover:bg-neutral-200 cursor-pointer"
              aria-label="Cambiar empresa"
              title="Cambiar empresa"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id={`${id}-rut`}
              role="combobox"
              aria-expanded={listaEmpresas && sugerenciasEmpresa.length > 0}
              aria-controls={`${id}-empresas`}
              aria-autocomplete="list"
              value={busquedaRut}
              onChange={(e) => {
                setBusquedaRut(e.target.value);
                setListaEmpresas(true);
              }}
              onFocus={() => setListaEmpresas(true)}
              onBlur={() => setListaEmpresas(false)}
              onKeyDown={(e) => e.key === 'Escape' && setListaEmpresas(false)}
              placeholder="Nombre o RUT de la empresa"
              maxLength={60}
              autoComplete="off"
              className={`${INPUT} pl-9`}
            />
            {listaEmpresas && sugerenciasEmpresa.length > 0 && (
              <ul id={`${id}-empresas`} role="listbox" className={LISTA}>
                {sugerenciasEmpresa.map((e) => (
                  <li key={e.id} role="option" aria-selected={false}>
                    <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => elegirEmpresa(e)} className={OPCION}>
                      <Building2 className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-neutral-900 truncate">{e.nombre}</span>
                        <span className="block text-xs text-neutral-500">
                          RUT {formatearRut(e.rut)} · {e.camiones.length} {e.camiones.length === 1 ? 'camión' : 'camiones'}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {ofrecerEmpresaNueva && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
            <p className="text-xs font-semibold text-amber-800">Ninguna empresa coincide. Regístrala:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={nuevaEmpresa.nombre || (buscaPorRut ? '' : busquedaRut)}
                onChange={(e) => setNuevaEmpresa((p) => ({ ...p, nombre: e.target.value }))}
                placeholder="Nombre o razón social"
                maxLength={120}
                className={INPUT}
                aria-label="Nombre de la empresa nueva"
              />
              <input
                value={nuevaEmpresa.rut || (buscaPorRut ? busquedaRut : '')}
                onChange={(e) => setNuevaEmpresa((p) => ({ ...p, rut: e.target.value }))}
                placeholder="RUT (76.543.210-3)"
                maxLength={12}
                className={INPUT}
                aria-label="RUT de la empresa nueva"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={registrarEmpresa}
                disabled={guardando}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
              >
                {guardando ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Registrar empresa
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 2. Camión de esa empresa */}
      {empresa && (
        <div className="space-y-1.5">
          <label htmlFor={`${id}-patente`} className={ETIQUETA}>
            {primerPaso + 1}. Patente del camión *
          </label>
          <div className="relative">
            <Truck className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id={`${id}-patente`}
              role="combobox"
              aria-expanded={listaCamiones && sugerenciasCamion.length > 0}
              aria-controls={`${id}-camiones`}
              aria-autocomplete="list"
              value={patente}
              onChange={(e) => {
                const texto = e.target.value;
                const camion = empresa.camiones.find((c) => c.patente === normalizarPatente(texto));
                onCambiar({ patente: texto, conductorNombre: camion ? camion.conductor_nombre : null });
                setListaCamiones(true);
              }}
              onFocus={() => setListaCamiones(true)}
              onBlur={() => {
                setListaCamiones(false);
                if (camionElegido) onCambiar({ patente: formatearPatente(patente), conductorNombre: valor?.conductorNombre ?? null });
              }}
              onKeyDown={(e) => e.key === 'Escape' && setListaCamiones(false)}
              placeholder={empresa.camiones.length ? 'Patente del camión' : 'La empresa no tiene camiones: escribe la patente'}
              maxLength={10}
              autoComplete="off"
              className={`${INPUT} pl-9 font-mono`}
            />
            {listaCamiones && sugerenciasCamion.length > 0 && (
              <ul id={`${id}-camiones`} role="listbox" className={LISTA}>
                {sugerenciasCamion.map((c) => (
                  <li key={c.id} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onMouseDown={(ev) => ev.preventDefault()}
                      onClick={() => elegirCamion(c.patente, c.conductor_nombre)}
                      className={OPCION}
                    >
                      <Truck className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                      <span className="min-w-0">
                        <span className="block text-sm font-mono font-semibold text-neutral-900">{formatearPatente(c.patente)}</span>
                        {c.conductor_nombre && <span className="block text-xs text-neutral-500 truncate">{c.conductor_nombre}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {patente.trim() && !camionElegido && validarPatente(patente) && sugerenciasCamion.length === 0 && (
            <p className="text-xs text-red-700">{validarPatente(patente)}</p>
          )}
          {ofrecerCamionNuevo && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
              <p className="text-xs font-semibold text-amber-800">
                La patente {formatearPatente(patente)} no está registrada en {empresa.nombre}. Regístrala:
              </p>
              <input
                value={conductorCamionNuevo}
                onChange={(e) => setConductorCamionNuevo(e.target.value)}
                placeholder="Conductor habitual (opcional)"
                maxLength={120}
                className={INPUT}
                aria-label="Conductor habitual del camión nuevo"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={registrarCamion}
                  disabled={guardando}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                >
                  {guardando ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Registrar camión
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Conductor */}
      {empresa && camionElegido && (
        <div className="space-y-1.5">
          <label htmlFor={`${id}-conductor`} className={ETIQUETA}>
            {primerPaso + 2}. Conductor {conductorObligatorio ? '*' : '(opcional)'}
          </label>
          {conductores.length > 0 && (
          <select
            id={`${id}-conductor`}
            value={escribirConductor ? OTRO_CONDUCTOR : valor?.conductorNombre ?? ''}
            onChange={(e) => {
              const otro = e.target.value === OTRO_CONDUCTOR;
              setOtroConductor(otro);
              onCambiar({ patente, conductorNombre: otro ? null : e.target.value || null });
            }}
            className={INPUT}
          >
            <option value="">{conductorObligatorio ? 'Elige el conductor' : 'Sin indicar'}</option>
            {conductores.map((n) => (
              <option key={n} value={n}>
                {n}
                {n === camionElegido.conductor_nombre ? ' (habitual de este camión)' : ''}
              </option>
            ))}
            {conductorObligatorio && <option value={OTRO_CONDUCTOR}>Otro conductor…</option>}
          </select>
          )}
          {escribirConductor && (
            <input
              id={conductores.length > 0 ? undefined : `${id}-conductor`}
              value={valor?.conductorNombre ?? ''}
              onChange={(e) => onCambiar({ patente, conductorNombre: e.target.value })}
              placeholder="Nombre del conductor"
              maxLength={120}
              autoComplete="off"
              className={INPUT}
              aria-label="Nombre del conductor"
            />
          )}
          {!conductorObligatorio && conductores.length === 0 && (
            <p className="text-xs text-neutral-500">La empresa no tiene conductores registrados.</p>
          )}
        </div>
      )}

      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );

}
