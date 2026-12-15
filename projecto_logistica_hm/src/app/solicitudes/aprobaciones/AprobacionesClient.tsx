'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  ThumbsUp,
  ThumbsDown,
  X,
  Eye,
  Car,
  Clock,
  Pencil,
  Search,
} from 'lucide-react';
import {
  aprobarSolicitudAction,
  rechazarSolicitudAction,
} from '@/app/actions/solicitudes.actions';
import { SolicitudLista, EstadoSolicitud, VehiculoInventario } from '@/types/solicitud.types';
import { UsuarioSucursalAsignada } from '@/types/auth.types';
import SolicitudDetalleModal from '@/components/SolicitudDetalleModal';
import BadgeEvento from '@/components/BadgeEvento';
import { formatFecha, hoyISO } from '@/lib/fechas';
import { codigoSolicitud } from '@/lib/codigoSolicitud';
import { ETIQUETA_FECHA_LIMITE, ETIQUETA_TIPO_SOLICITUD } from '@/lib/textos';
import { iniciadorNombre } from '@/lib/iniciador';
import { urlSinParametro } from '@/lib/enlaceNotificacion';
import AbrirSolicitudDesdeUrl from '@/components/AbrirSolicitudDesdeUrl';
import { useConfirmacion } from '@/components/Confirmacion';
import { esClicEnControl } from '@/components/FilaAbreDetalle';
import { coincideBusquedaBandeja } from '@/lib/buscadorBandeja';
import { fechaMinimaEntrega, type FechaMinimaEntrega, type ZonasPorSucursal } from '@/lib/tiemposTraslado';

const SIN_ZONAS: ZonasPorSucursal = {};

/** Fecha mínima de entrega por los tiempos de traslado de sus vehículos (null si no aplica). */
function minimaDeSolicitud(sol: SolicitudLista, zonas: ZonasPorSucursal): FechaMinimaEntrega | null {
  if (sol.sin_traslado) return null;
  return fechaMinimaEntrega(
    (sol.vehiculos ?? []).map((v) => v.sucursal_origen),
    sol.sucursal_destino ?? sol.sucursal,
    zonas,
    hoyISO()
  );
}

interface FeedbackState {
  type: 'success' | 'error';
  message: string;
}

interface ViewerInfo {
  id: string;
  nombre: string;
  apellido: string;
  rol: 'administrador' | 'ejecutivo' | 'jefe_local' | 'logistica';
  sucursal_id: number | null;
}

interface AprobacionesClientProps {
  solicitudes: SolicitudLista[];
  vehiculos: VehiculoInventario[];
  /** Zona de cada sucursal, para la fecha mínima por tiempo de traslado. */
  zonasSucursales?: ZonasPorSucursal;
  /** Sucursales del Jefe Local: principal + las que encabeza como encargado. */
  sucursalesAsignadas: UsuarioSucursalAsignada[];
  viewer: ViewerInfo;
  /** R2: solicitud que se abre al entrar desde una notificación (`?solicitud=`). */
  solicitudInicialId?: string | null;
}

const PRE_DESPACHO: EstadoSolicitud[] = [
  'pendiente_aprobacion',
  'aprobada',
  'pendiente',
  'priorizada',
];

function fechaInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const anio = d.getUTCFullYear();
  const mes = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(d.getUTCDate()).padStart(2, '0');
  return `${anio}-${mes}-${dia}`;
}

const tipoLabel = ETIQUETA_TIPO_SOLICITUD;

export default function AprobacionesClient({
  solicitudes,
  vehiculos,
  zonasSucursales = SIN_ZONAS,
  sucursalesAsignadas,
  viewer,
  solicitudInicialId = null,
}: AprobacionesClientProps) {
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<SolicitudLista | null>(null);
  const [rejectMotivo, setRejectMotivo] = useState('');
  const [approveTarget, setApproveTarget] = useState<SolicitudLista | null>(null);
  const minimaAprobacion = useMemo(
    () => (approveTarget ? minimaDeSolicitud(approveTarget, zonasSucursales) : null),
    [approveTarget, zonasSucursales]
  );
  const [aprobacionFecha, setAprobacionFecha] = useState('');
  const [editarFecha, setEditarFecha] = useState(false);
  const { avisar, dialogoConfirmacion } = useConfirmacion();
  // QA #16: fecha propuesta que ya pasó; el servidor la rechazaría.
  const [fechaVencida, setFechaVencida] = useState<string | null>(null);
  const solicitudInicial = solicitudInicialId ? solicitudes.find((s) => s.id === solicitudInicialId) ?? null : null;
  const [detailTarget, setDetailTarget] = useState<SolicitudLista | null>(solicitudInicial);
  const [busqueda, setBusqueda] = useState('');

  const esAdmin = viewer.rol === 'administrador';
  const esJefeLocal = viewer.rol === 'jefe_local';

  const sucursalesJefeLocal = useMemo(
    () => new Set(sucursalesAsignadas.map((s) => s.id)),
    [sucursalesAsignadas]
  );

  const pendientesAprobar = useMemo(() => {
    let lista = solicitudes.filter((s) => s.estado === 'pendiente_aprobacion');
    if (esJefeLocal) {
      if (sucursalesJefeLocal.size === 0) return [];
      lista = lista.filter((s) => sucursalesJefeLocal.has(s.sucursal));
    }
    return lista;
  }, [solicitudes, esJefeLocal, sucursalesJefeLocal]);

  const visibles = useMemo(
    () => pendientesAprobar.filter((s) => coincideBusquedaBandeja(s, busqueda)),
    [pendientesAprobar, busqueda]
  );

  function puedoRechazar(sol: SolicitudLista): boolean {
    if (esAdmin) return true;
    if (esJefeLocal)
      return sucursalesJefeLocal.size > 0 && sucursalesJefeLocal.has(sol.sucursal);
    return false;
  }

  function cerrarDetalle() {
    setDetailTarget(null);
    window.history.replaceState(null, '', urlSinParametro(window.location.href, 'solicitud'));
  }

  function abrirAprobacion(sol: SolicitudLista) {
    const fecha = fechaInputValue(sol.fecha_limite);
    const minima = minimaDeSolicitud(sol, zonasSucursales);
    // Vencida o ya más corta que el tiempo de traslado: hay que elegir otra.
    const vencida = !!fecha && (fecha < hoyISO() || (!!minima && fecha < minima.fecha));
    setFechaVencida(vencida ? fecha : null);
    setAprobacionFecha(vencida ? '' : fecha);
    setEditarFecha(!fecha || vencida);
    setApproveTarget(sol);
  }

  async function handleConfirmarAprobacion() {
    if (!approveTarget) return;
    setIsSubmitting(true);
    try {
      const result = await aprobarSolicitudAction(approveTarget.id, aprobacionFecha.trim());
      if (!result.success) {
        // QA #46: el error se muestra sobre el modal, no detrás.
        void avisar(result.error || 'Error al aprobar.', 'No se pudo aprobar');
      } else {
        setFeedback({ type: 'success', message: result.message || 'Aprobada.' });
        setApproveTarget(null);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmarRechazo() {
    if (!rejectTarget) return;
    setIsSubmitting(true);
    try {
      const result = await rechazarSolicitudAction(rejectTarget.id, rejectMotivo);
      if (!result.success) {
        void avisar(result.error || 'Error al rechazar.', 'No se pudo rechazar');
      } else {
        setFeedback({ type: 'success', message: result.message || 'Rechazada.' });
        setRejectTarget(null);
        setRejectMotivo('');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`flex items-center gap-3 p-4 rounded-xl border text-sm ${feedback.type === 'success'
            ? 'bg-green-50 text-green-800 border-green-200'
            : 'bg-red-50 text-red-800 border-red-200'
            }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0" />
          )}
          <span className="flex-1">{feedback.message}</span>
          <button onClick={() => setFeedback(null)} className="cursor-pointer" aria-label="Cerrar">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div>
        <h1 className="text-2xl font-bold tracking-tight">Aprobaciones</h1>
        <p className="text-sm text-neutral-500">
          Aprobar o rechazar solicitudes pendientes de aprobación de tus sucursales.
        </p>
      </div>

      {pendientesAprobar.length > 0 && (
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value.slice(0, 60))}
            placeholder="Buscar por N° de solicitud, ejecutivo o sucursal"
            aria-label="Buscar solicitudes por aprobar"
            className="w-full bg-white border border-neutral-300 rounded-xl pl-9 pr-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
          />
        </div>
      )}

      <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
        {pendientesAprobar.length === 0 ? (
          <div className="p-12 text-center text-neutral-400">
            <CheckCircle2 className="w-10 h-10 mx-auto mb-3 text-neutral-300" />
            <p>No hay solicitudes pendientes de aprobación.</p>
          </div>
        ) : visibles.length === 0 ? (
          <div className="p-12 text-center text-neutral-400">
            <Search className="w-10 h-10 mx-auto mb-3 text-neutral-300" />
            <p>Ninguna solicitud por aprobar coincide con «{busqueda.trim()}».</p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {visibles.map((sol) => (
              <div
                key={sol.id}
                onClick={(e) => !esClicEnControl(e) && setDetailTarget(sol)}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 cursor-pointer hover:bg-neutral-50 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm text-neutral-500">{codigoSolicitud(sol)}</span>
                    {sol.tipo_solicitud === 'evento' && <BadgeEvento />}
                    <span className="px-2 py-0.5 rounded-md text-xs bg-amber-50 text-amber-700 border border-amber-200">
                      Pendiente
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-neutral-900">
                    {sol.sucursal_nombre || 'Sucursal'} · {tipoLabel[sol.tipo_solicitud]}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-neutral-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      Creada: {formatFecha(sol.fecha_creacion)}
                    </span>
                    {sol.fecha_limite && (
                      <span>{ETIQUETA_FECHA_LIMITE}: {formatFecha(sol.fecha_limite)}</span>
                    )}
                    {iniciadorNombre(sol) && (
                      <span>Iniciada por: {iniciadorNombre(sol)}</span>
                    )}
                  </div>
                  {sol.vehiculos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sol.vehiculos.map((v) => (
                        <span
                          key={v.solicitud_vehiculo_id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-50 border border-neutral-200 text-xs text-neutral-700"
                        >
                          <Car className="w-3 h-3" />
                          {/* QA #19: modelo y chasis, no solo la patente (los importados no tienen). */}
                          {v.marca} {v.modelo} · <span className="font-mono">{v.chasis}</span>
                          {v.patente ? ` · ${v.patente}` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setDetailTarget(sol)}
                    className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100 transition-colors cursor-pointer"
                    title="Ver detalle"
                  >
                    <Eye className="w-5 h-5" />
                  </button>
                  {puedoRechazar(sol) && (
                    <>
                      <button
                        onClick={() => abrirAprobacion(sol)}
                        disabled={isSubmitting}
                        className="px-4 py-2 rounded-xl bg-neutral-900 text-white text-sm font-semibold hover:bg-neutral-700 disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <ThumbsUp className="w-4 h-4" />
                        Aprobar
                      </button>
                      <button
                        onClick={() => {
                          setRejectMotivo('');
                          setRejectTarget(sol);
                        }}
                        disabled={isSubmitting}
                        className="px-4 py-2 rounded-xl border border-neutral-300 text-neutral-700 text-sm font-semibold hover:border-red-300 hover:text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <ThumbsDown className="w-4 h-4" />
                        Rechazar
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {approveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-neutral-900">Aprobar solicitud</h3>
              <button
                onClick={() => setApproveTarget(null)}
                className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-neutral-500 mb-4">
              Aprobando la solicitud {codigoSolicitud(approveTarget)}. Este es el plazo de entrega
              propuesto por el ejecutivo: puedes aceptarlo o modificarlo.
            </p>
            <label className="block text-xs font-semibold text-neutral-600 uppercase tracking-wider mb-1">
              {ETIQUETA_FECHA_LIMITE} *
            </label>
            <input
              type="date"
              min={minimaAprobacion?.fecha ?? hoyISO()}
              disabled={!editarFecha}
              value={aprobacionFecha}
              onChange={(e) => setAprobacionFecha(e.target.value)}
              className={`w-full rounded-lg border p-3 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900 ${
                editarFecha
                  ? 'border-neutral-300 bg-white text-neutral-900'
                  : 'border-neutral-200 bg-neutral-100 text-neutral-600 cursor-not-allowed'
              }`}
            />
            {fechaVencida && (
              <p className="mt-1.5 text-xs text-amber-700">
                {fechaVencida < hoyISO()
                  ? `La fecha propuesta (${formatFecha(fechaVencida)}) ya pasó: elige una nueva.`
                  : `La fecha propuesta (${formatFecha(fechaVencida)}) es más corta que el tiempo de traslado: elige una nueva.`}
              </p>
            )}
            {minimaAprobacion && (
              <p className="mt-1.5 text-xs text-neutral-500">
                Desde el {formatFecha(minimaAprobacion.fecha)} por el traslado del vehículo más lejano ({minimaAprobacion.detalle}).
              </p>
            )}
            {!editarFecha && aprobacionFecha && (
              <p className="mt-1.5 text-xs text-neutral-500">
                Fecha propuesta por el ejecutivo. Presiona «Modificar» para cambiarla.
              </p>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                onClick={() => setApproveTarget(null)}
                className="px-4 py-2 rounded-lg text-sm text-neutral-600 hover:bg-neutral-100 cursor-pointer"
              >
                Cancelar
              </button>
              {!editarFecha && (
                <button
                  onClick={() => setEditarFecha(true)}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl border border-neutral-300 text-neutral-700 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Pencil className="w-4 h-4" />
                  Modificar
                </button>
              )}
              <button
                onClick={handleConfirmarAprobacion}
                disabled={isSubmitting || !aprobacionFecha.trim()}
                className="px-4 py-2 rounded-xl bg-neutral-900 text-white text-sm font-semibold disabled:opacity-50 hover:bg-neutral-700 cursor-pointer inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isSubmitting ? 'Aprobando...' : editarFecha ? 'Confirmar modificación' : 'Aceptar fecha'}
              </button>
            </div>
          </div>
        </div>
      )}

      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-neutral-900">Rechazar solicitud</h3>
              <button
                onClick={() => setRejectTarget(null)}
                className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-neutral-500 mb-4">
              Rechazando la solicitud {codigoSolicitud(rejectTarget)}. Indica el motivo del rechazo
              (quedará registrado).
            </p>
            <textarea
              value={rejectMotivo}
              onChange={(e) => setRejectMotivo(e.target.value)}
              rows={3}
              placeholder="Motivo del rechazo (mínimo 5 caracteres)"
              className="w-full rounded-lg border border-neutral-300 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-900"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg text-sm text-neutral-600 hover:bg-neutral-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmarRechazo}
                disabled={isSubmitting || rejectMotivo.trim().length < 5}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold disabled:opacity-50 hover:bg-red-700 cursor-pointer"
              >
                Confirmar rechazo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Si la solicitud del aviso ya no está en esta lista, se abre en consulta. */}
      {solicitudInicialId && !solicitudInicial && <AbrirSolicitudDesdeUrl solicitudId={solicitudInicialId} />}

      {detailTarget && (
        <SolicitudDetalleModal
          solicitud={detailTarget}
          vehiculosInventario={vehiculos}
          onClose={cerrarDetalle}
          acciones={
            detailTarget.estado === 'pendiente_aprobacion' && puedoRechazar(detailTarget) ? (
              <>
                <button
                  onClick={() => {
                    const sol = detailTarget;
                    cerrarDetalle();
                    abrirAprobacion(sol);
                  }}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-neutral-900 text-white text-sm font-semibold hover:bg-neutral-700 disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <ThumbsUp className="w-4 h-4" />
                  Aprobar
                </button>
                <button
                  onClick={() => {
                    const sol = detailTarget;
                    cerrarDetalle();
                    setRejectMotivo('');
                    setRejectTarget(sol);
                  }}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl border border-neutral-300 text-neutral-700 text-sm font-semibold hover:border-red-300 hover:text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <ThumbsDown className="w-4 h-4" />
                  Rechazar
                </button>
              </>
            ) : undefined
          }
          onMensaje={(tipo, mensaje) =>
            tipo === 'error' ? void avisar(mensaje, 'No se pudo completar') : setFeedback({ type: tipo, message: mensaje })
          }
          onCancelar={() => {}}
          puedeCancelar={false}
          puedeGestionarVehiculos={
            PRE_DESPACHO.includes(detailTarget.estado) && puedoRechazar(detailTarget)
          }
          currentUserId={viewer.id}
          currentUserRol={viewer.rol}
        />
      )}
      {dialogoConfirmacion}
    </div>
  );
}
