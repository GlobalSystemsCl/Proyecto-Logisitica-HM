'use client';

import { useEffect, useMemo, useRef, useState, DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  CalendarClock,
  CalendarPlus,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Filter,
  GripVertical,
  PackageCheck,
  PackageSearch,
  RotateCcw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import type { SolicitudLista } from '@/types/solicitud.types';
import type { UserRole } from '@/types/auth.types';
import SolicitudDetalleModal from '@/components/SolicitudDetalleModal';
import BadgeEvento from '@/components/BadgeEvento';
import DescargarCalendarizacion from '@/components/DescargarCalendarizacion';
import {
  calendarizarSolicitudAction,
  descalendarizarSolicitudAction,
  despacharSolicitudAction,
  cancelarDespachoSolicitudAction,
  recalendarizarSolicitudAction,
  cancelarEnTransitoAction,
} from '@/app/actions/solicitudes.actions';
import { CancelarTransitoModal, ProgramarModal, RecepcionModal, ReprogramarModal } from '@/components/ModalesTraslado';
import type { EmpresaTransporte } from '@/types/transportista.types';
import { textoTransporte } from '@/lib/transporte';
import { recibirSolicitudConFotos } from '@/lib/recepcionCliente';
import { formatFecha, formatFechaLarga, hoyISO } from '@/lib/fechas';
import { codigoSolicitud } from '@/lib/codigoSolicitud';
import {
  ACCIONES_DESHACER_TRASLADO,
  ETIQUETA_FECHA_LIMITE,
  ETIQUETA_TIPO_SOLICITUD,
  textoConfirmacionDeshacer,
  etiquetaEstadoEvento,
  type AccionDeshacerTraslado,
} from '@/lib/textos';
import {
  FILTROS_CALENDARIO_INICIALES,
  agruparPorDia,
  cumpleFiltros,
  desplazar,
  estadoPlazo,
  filtrosAParams,
  hayFiltrosCalendario,
  indicadoresCalendario,
  tituloPeriodo,
  type FiltrosCalendario,
  diasDeTraslado,
  type VistaCalendario,
} from '@/lib/calendario';
import { urlSinParametro } from '@/lib/enlaceNotificacion';
import AbrirSolicitudDesdeUrl from '@/components/AbrirSolicitudDesdeUrl';
import ModalGuiaDespacho from '@/components/ModalGuiaDespacho';
import { useConfirmacion } from '@/components/Confirmacion';
import { lineasVehiculos } from '@/lib/vehiculo';
import { rutaSolicitud } from '@/lib/origenSolicitud';
import { ordenarPorPrioridad } from '@/lib/prioridades';

interface Opcion {
  id: number | string;
  nombre: string | null;
}

interface Props {
  vista: VistaCalendario;
  fecha: string;
  dias: string[];
  filtrosIniciales: FiltrosCalendario;
  /** Programadas, en tránsito o recibidas dentro del rango visible. */
  programadas: SolicitudLista[];
  /** Priorizadas o asignadas, aún sin fecha de despacho. */
  porProgramar: SolicitudLista[];
  reprogramaciones: Record<string, number>;
  sucursales: Opcion[];
  zonas: Opcion[];
  encargados: Array<{ id: string; nombre: string }>;
  viewer: { id: string; rol: string; sucursal_id: number | null };
  sucursales_asignadas?: Array<{ id: number; nombre: string | null }>;
  /** R10: empresas activas con sus camiones activos (solo se cargan para Logística). */
  empresas?: EmpresaTransporte[];
  /** R2: solicitud que se abre al entrar desde una notificación (`?solicitud=`). */
  solicitudInicialId?: string | null;
}

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const ETIQUETA_VISTA: Record<VistaCalendario, string> = { mes: 'Mes', semana: 'Semana', dia: 'Día' };

const tipoLabel = ETIQUETA_TIPO_SOLICITUD;

const ESTADO_TARJETA: Record<string, { texto: string; clase: string }> = {
  calendarizada: { texto: 'Programada', clase: 'bg-blue-100 text-blue-800' },
  en_transito: { texto: 'En tránsito', clase: 'bg-orange-100 text-orange-800' },
  entregada: { texto: 'Recepcionada', clase: 'bg-green-100 text-green-800' },
  finalizada: { texto: 'Entregada al cliente', clase: 'bg-neutral-900 text-white' },
};

/** Etiqueta del estado; en un evento, "En el evento" y "Regresó del evento". */
function estadoTarjeta(s: SolicitudLista) {
  const base = ESTADO_TARJETA[s.estado];
  const deEvento = etiquetaEstadoEvento(s.tipo_solicitud, s.estado);
  return base && deEvento ? { ...base, texto: deEvento } : base;
}

const CHIP_PLAZO = {
  atrasada: { texto: 'Atrasada', clase: 'bg-red-50 text-red-700 border-red-200' },
  fuera_de_plazo: { texto: 'Llega después de la fecha límite', clase: 'bg-amber-50 text-amber-800 border-amber-200' },
  a_tiempo: null,
} as const;

function ruta(s: SolicitudLista): string {
  return rutaSolicitud(s);
}

/** N° visible de la solicitud: el mismo que muestra su detalle. */
function numero(s: SolicitudLista): string {
  return codigoSolicitud(s);
}

function TipoChip({ s, tamano = 'sm' }: { s: SolicitudLista; tamano?: 'sm' | 'md' }) {
  if (s.tipo_solicitud === 'evento') return <BadgeEvento tamano={tamano} />;
  return (
    <span className="px-1.5 py-0.5 rounded text-[10px] bg-neutral-100 text-neutral-600 border border-neutral-200">
      {tipoLabel[s.tipo_solicitud]}
    </span>
  );
}

export default function CalendarizacionesClient({
  vista,
  fecha,
  dias,
  filtrosIniciales,
  programadas,
  porProgramar,
  reprogramaciones,
  sucursales,
  zonas,
  encargados,
  viewer,
  sucursales_asignadas = [],
  empresas = [],
  solicitudInicialId = null,
}: Props) {
  const router = useRouter();
  const hoy = hoyISO();

  const [filtros, setFiltrosState] = useState<FiltrosCalendario>(filtrosIniciales);
  const { confirmar, avisar, dialogoConfirmacion } = useConfirmacion();
  const [mostrarFiltros, setMostrarFiltros] = useState(hayFiltrosCalendario(filtrosIniciales));
  const [diaSeleccionado, setDiaSeleccionado] = useState<string | null>(vista === 'dia' ? fecha : null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  // QA #41: confirmación breve al programar o reprogramar.
  const [exito, setExito] = useState<string | null>(null);
  // QA #40: al elegir un día, su detalle (bajo el calendario) se desplaza a la vista.
  const panelDiaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (diaSeleccionado && vista !== 'dia') {
      panelDiaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [diaSeleccionado, vista]);
  useEffect(() => {
    if (!exito) return;
    const t = setTimeout(() => setExito(null), 4000);
    return () => clearTimeout(t);
  }, [exito]);
  const [programar, setProgramar] = useState<{ id: string; fecha: string; elegirFecha?: boolean } | null>(null);
  const [listaEmpresas, setListaEmpresas] = useState<EmpresaTransporte[]>(empresas);
  const [recibirTarget, setRecibirTarget] = useState<SolicitudLista | null>(null);
  const [reprogramar, setReprogramar] = useState<{ sol: SolicitudLista; fecha: string | null } | null>(null);
  const [cancelarTarget, setCancelarTarget] = useState<SolicitudLista | null>(null);
  const solicitudInicial = solicitudInicialId
    ? [...porProgramar, ...programadas].find((s) => s.id === solicitudInicialId) ?? null
    : null;
  const [detalle, setDetalle] = useState<SolicitudLista | null>(solicitudInicial);
  /** R15: solicitud a despachar (pide la guía de cada vehículo). */
  const [despachar, setDespachar] = useState<SolicitudLista | null>(null);

  const puedeCalendarizar = viewer.rol === 'logistica';
  const puedeDespachar = viewer.rol === 'administrador' || viewer.rol === 'logistica';
  const esAdmin = viewer.rol === 'administrador';
  const ctx = useMemo(() => ({ hoy, reprogramaciones }), [hoy, reprogramaciones]);

  const puedeRecibir = (s: SolicitudLista) => {
    if (esAdmin) return true;
    if (viewer.rol !== 'jefe_local') return false;
    const asignadas = sucursales_asignadas.length > 0
      ? sucursales_asignadas.map((suc) => suc.id)
      : viewer.sucursal_id !== null ? [viewer.sucursal_id] : [];
    return asignadas.includes(s.sucursal_destino ?? s.sucursal);
  };

  // --- URL: vista y fecha recargan datos del servidor; los filtros solo se reflejan ---
  function urlCon(cambios: { vista?: VistaCalendario; fecha?: string; filtros?: FiltrosCalendario }): string {
    const p = new URLSearchParams({
      vista: cambios.vista ?? vista,
      fecha: cambios.fecha ?? fecha,
      ...filtrosAParams(cambios.filtros ?? filtros),
    });
    return `?${p.toString()}`;
  }

  function irA(cambios: { vista?: VistaCalendario; fecha?: string }) {
    router.push(urlCon(cambios), { scroll: false });
  }

  function setFiltros(nuevos: FiltrosCalendario) {
    setFiltrosState(nuevos);
    window.history.replaceState(null, '', urlCon({ filtros: nuevos }));
  }

  // --- Datos filtrados ---
  const visibles = useMemo(() => programadas.filter((s) => cumpleFiltros(s, filtros, ctx)), [programadas, filtros, ctx]);
  const pendientes = useMemo(() => {
    // Las pendientes no tienen estado de calendario ni fecha: se ignoran esos filtros.
    const sinEstado = { ...filtros, estado: '' as const, soloReprogramadas: false };
    // QA #39: en el orden de la cola (prioridad y luego fecha límite).
    return ordenarPorPrioridad(porProgramar.filter((s) => cumpleFiltros(s, sinEstado, ctx)));
  }, [porProgramar, filtros, ctx]);
  const porDia = useMemo(() => agruparPorDia(visibles), [visibles]);
  const indicadores = useMemo(() => indicadoresCalendario(visibles, pendientes, ctx), [visibles, pendientes, ctx]);

  const mesDeReferencia = fecha.slice(0, 7);
  const delDiaSeleccionado = diaSeleccionado ? porDia[diaSeleccionado] ?? [] : [];

  // --- Arrastrar y soltar ---
  function handleDragStart(e: DragEvent<HTMLDivElement>, id: string) {
    setDraggedId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>, dia: string) {
    if (dia < hoy) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTarget(dia);
  }


  async function handleDrop(e: DragEvent<HTMLDivElement>, dia: string) {
    e.preventDefault();
    setDropTarget(null);
    setDraggedId(null);
    const id = e.dataTransfer.getData('text/plain');
    if (!id || dia < hoy) return;

    // Programar pide el transportista (y avisa si el día supera la fecha límite).
    const pendiente = pendientes.find((s) => s.id === id);
    if (pendiente) {
      setProgramar({ id, fecha: dia });
      return;
    }
    // Arrastrar una ya programada a otro día = reprogramarla (con motivo y aviso urgente).
    const programada = visibles.find((s) => s.id === id && s.estado === 'calendarizada');
    if (programada && programada.fecha_tentativa_despacho?.slice(0, 10) !== dia) {
      setReprogramar({ sol: programada, fecha: dia });
    }
  }

  async function accion(id: string, fn: () => Promise<{ success: boolean; error?: string }>) {
    setLoading(id);
    try {
      const result = await fn();
      if (!result.success) void avisar(result.error ?? 'No se pudo completar la acción.', 'No se pudo completar');
    } finally {
      setLoading(null);
    }
  }

  /** Las acciones que deshacen un paso piden confirmación (explican qué hacen). */
  async function deshacer(s: SolicitudLista, tipo: AccionDeshacerTraslado, fn: () => Promise<{ success: boolean; error?: string }>) {
    if (!(await confirmar({ titulo: ACCIONES_DESHACER_TRASLADO[tipo].etiqueta, mensaje: textoConfirmacionDeshacer(tipo, numero(s)), textoConfirmar: ACCIONES_DESHACER_TRASLADO[tipo].etiqueta }))) return;
    void accion(s.id, fn);
  }

  // --- Tarjetas ---
  function chips(s: SolicitudLista) {
    const plazo = CHIP_PLAZO[estadoPlazo(s, hoy)];
    const veces = reprogramaciones[s.id] ?? 0;
    return (
      <>
        {plazo && <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${plazo.clase}`}>{plazo.texto}</span>}
        {veces > 0 && (
          <span className="px-1.5 py-0.5 rounded border text-[10px] font-semibold bg-purple-50 text-purple-700 border-purple-200">
            Reprogramada {veces > 1 ? `${veces} veces` : '1 vez'}
          </span>
        )}
      </>
    );
  }

  function acciones(s: SolicitudLista) {
    const btn = 'flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer';
    const ocupado = loading === s.id;
    return (
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setDetalle(s)} className={`${btn} text-neutral-700 border border-neutral-300 hover:bg-neutral-100`}>
          <Eye className="w-3 h-3" /> Ver detalle
        </button>
        {puedeDespachar && s.estado === 'calendarizada' && (
          <button onClick={() => setDespachar(s)} disabled={ocupado} className={`${btn} text-white bg-sky-600 hover:bg-sky-700`}>
            <PackageSearch className="w-3 h-3" /> Despachar
          </button>
        )}
        {puedeCalendarizar && s.estado === 'calendarizada' && (
          <button onClick={() => setReprogramar({ sol: s, fecha: null })} disabled={ocupado} className={`${btn} text-blue-700 border border-blue-200 hover:bg-blue-50`}>
            <CalendarClock className="w-3 h-3" /> Reprogramar
          </button>
        )}
        {puedeCalendarizar && s.estado === 'calendarizada' && (
          <button
            onClick={() => deshacer(s, 'volver_a_cola', () => descalendarizarSolicitudAction(s.id))}
            disabled={ocupado}
            title={ACCIONES_DESHACER_TRASLADO.volver_a_cola.ayuda}
            className={`${btn} text-red-600 border border-red-200 hover:bg-red-50`}
          >
            <RotateCcw className="w-3 h-3" /> {ACCIONES_DESHACER_TRASLADO.volver_a_cola.etiqueta}
          </button>
        )}
        {puedeDespachar && s.estado === 'en_transito' && (
          <button
            onClick={() => deshacer(s, 'revertir_despacho', () => cancelarDespachoSolicitudAction(s.id))}
            disabled={ocupado}
            title={ACCIONES_DESHACER_TRASLADO.revertir_despacho.ayuda}
            className={`${btn} text-neutral-700 bg-neutral-100 border border-neutral-300 hover:bg-neutral-200`}
          >
            <RotateCcw className="w-3 h-3" /> {ACCIONES_DESHACER_TRASLADO.revertir_despacho.etiqueta}
          </button>
        )}
        {puedeCalendarizar && s.estado === 'en_transito' && (
          <button onClick={() => setCancelarTarget(s)} disabled={ocupado} className={`${btn} text-red-600 border border-red-200 hover:bg-red-50`}>
            <X className="w-3 h-3" /> Cancelar traslado
          </button>
        )}
        {puedeRecibir(s) && s.estado === 'en_transito' && (
          <button onClick={() => setRecibirTarget(s)} disabled={ocupado} className={`${btn} text-white bg-green-600 hover:bg-green-700`}>
            <PackageCheck className="w-3 h-3" /> Recibido
          </button>
        )}
      </div>
    );
  }

  function tarjetaCompleta(s: SolicitudLista) {
    const estado = estadoTarjeta(s);
    return (
      <div key={s.id} className="p-4 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-xs font-bold text-neutral-900 px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200">{numero(s)}</span>
          <span className="text-sm font-semibold text-neutral-900">{ruta(s)}</span>
          {estado && <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${estado.clase}`}>{estado.texto}</span>}
          <TipoChip s={s} tamano="md" />
          {chips(s)}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
          <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> Despacho programado: {formatFecha(s.fecha_tentativa_despacho) || '—'}</span>
          <span>{ETIQUETA_FECHA_LIMITE}: {formatFecha(s.fecha_limite) || '—'}</span>
          {s.fecha_despacho && <span>Despachado: {formatFecha(s.fecha_despacho)}</span>}
          {s.fecha_recepcion && <span>Recibido: {formatFecha(s.fecha_recepcion)}</span>}
          {s.logistica_nombre && <span>Logística: {s.logistica_nombre}</span>}
          {s.transportista && (
            <span className="flex items-center gap-1">
              <Truck className="w-3 h-3" /> {textoTransporte(s)}
            </span>
          )}
        </div>
        {s.vehiculos.length > 0 && (
          <p className="text-xs text-neutral-500 flex items-center gap-1">
            <Car className="w-3 h-3" /> {s.vehiculos.map((v) => v.patente || v.chasis).join(', ')}
          </p>
        )}
        {acciones(s)}
      </div>
    );
  }

  function tarjetaCompacta(s: SolicitudLista) {
    const estado = estadoTarjeta(s);
    const arrastrable = puedeCalendarizar && s.estado === 'calendarizada';
    return (
      <div
        key={s.id}
        draggable={arrastrable && loading !== s.id}
        onDragStart={(e) => arrastrable && handleDragStart(e, s.id)}
        onDragEnd={() => { setDraggedId(null); setDropTarget(null); }}
        onClick={(e) => { e.stopPropagation(); setDetalle(s); }}
        title={arrastrable ? 'Clic para ver el detalle · Arrastra a otro día para reprogramar' : 'Clic para ver el detalle'}
        className={`p-2 rounded-lg border text-left space-y-1 ${s.tipo_solicitud === 'evento' ? 'bg-fuchsia-50 border-fuchsia-300 hover:border-fuchsia-500' : 'bg-white border-neutral-200 hover:border-neutral-400'} ${arrastrable ? 'cursor-grab' : 'cursor-pointer'} ${draggedId === s.id ? 'opacity-50' : ''}`}
      >
        <p className="font-mono text-[10px] font-bold text-neutral-900">{numero(s)}</p>
        <p className="text-[11px] font-semibold text-neutral-900 truncate">{ruta(s)}</p>
        <div className="flex flex-wrap gap-1">
          {s.tipo_solicitud === 'evento' && <BadgeEvento tamano="sm" />}
          {estado && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${estado.clase}`}>{estado.texto}</span>}
          {chips(s)}
        </div>
        <p className="text-[10px] text-neutral-500 truncate">{s.vehiculos.map((v) => v.patente || v.chasis).join(', ') || 'Sin vehículos'}</p>
      </div>
    );
  }

  function celdaDropProps(dia: string) {
    if (!puedeCalendarizar || dia < hoy) return {};
    return {
      onDragOver: (e: DragEvent<HTMLDivElement>) => handleDragOver(e, dia),
      onDragLeave: () => setDropTarget(null),
      onDrop: (e: DragEvent<HTMLDivElement>) => handleDrop(e, dia),
    };
  }

  // --- Indicadores clicables ---
  const tarjetasIndicadores: Array<{ clave: string; titulo: string; valor: number; clase: string; aplicar?: () => void; activo?: boolean }> = [
    { clave: 'prog', titulo: 'Programados', valor: indicadores.programados, clase: 'bg-white border-neutral-200 text-neutral-900', aplicar: () => setFiltros({ ...filtros, estado: filtros.estado === 'calendarizada' ? '' : 'calendarizada' }), activo: filtros.estado === 'calendarizada' },
    { clave: 'trans', titulo: 'En tránsito', valor: indicadores.enTransito, clase: 'bg-neutral-900 border-neutral-900 text-white', aplicar: () => setFiltros({ ...filtros, estado: filtros.estado === 'en_transito' ? '' : 'en_transito' }), activo: filtros.estado === 'en_transito' },
    { clave: 'rec', titulo: 'Recepcionados', valor: indicadores.recepcionados, clase: 'bg-white border-neutral-200 text-neutral-900', aplicar: () => setFiltros({ ...filtros, estado: filtros.estado === 'entregada' ? '' : 'entregada' }), activo: filtros.estado === 'entregada' },
    { clave: 'atr', titulo: 'Atrasados', valor: indicadores.atrasados, clase: 'bg-red-50 border-red-200 text-red-900', aplicar: () => setFiltros({ ...filtros, plazo: filtros.plazo === 'atrasada' ? '' : 'atrasada' }), activo: filtros.plazo === 'atrasada' },
    { clave: 'fuera', titulo: 'Llegan después de la fecha límite', valor: indicadores.fueraDePlazo, clase: 'bg-amber-50 border-amber-200 text-amber-900', aplicar: () => setFiltros({ ...filtros, plazo: filtros.plazo === 'fuera_de_plazo' ? '' : 'fuera_de_plazo' }), activo: filtros.plazo === 'fuera_de_plazo' },
    { clave: 'repro', titulo: 'Reprogramados', valor: indicadores.reprogramados, clase: 'bg-purple-50 border-purple-200 text-purple-900', aplicar: () => setFiltros({ ...filtros, soloReprogramadas: !filtros.soloReprogramadas }), activo: filtros.soloReprogramadas },
    { clave: 'sin', titulo: 'Sin programar', valor: indicadores.sinProgramar, clase: 'bg-white border-neutral-200 text-neutral-900' },
  ];

  const selectCls = 'bg-white border border-neutral-300 rounded-xl px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900';

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900 flex items-center gap-2">
            {/* QA #23: "Gestión" solo para quien programa; el resto consulta. */}
            <Calendar className="w-6 h-6" /> {puedeCalendarizar ? 'Gestión Logística' : 'Calendario de traslados'}
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            {puedeCalendarizar
              ? 'Arrastra las solicitudes al calendario para programarlas. En la vista semanal puedes arrastrar una ya programada para reprogramarla.'
              : viewer.rol === 'administrador'
                ? 'Solo Logística programa los traslados: aquí ves lo programado y lo que falta por programar. Haz clic en un día para ver sus traslados.'
                : 'Haz clic en un día para ver sus traslados.'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={filtros.busqueda}
              onChange={(e) => setFiltros({ ...filtros, busqueda: e.target.value.replace(/^#/, '').slice(0, 40) })}
              placeholder="Buscar N° de solicitud, chasis, patente del camión o RUT"
              aria-label="Buscar solicitud"
              className={`${selectCls} w-full pl-9`}
            />
          </div>
          <div className="inline-flex rounded-xl border border-neutral-300 bg-white p-0.5" role="group" aria-label="Vista">
            {(['mes', 'semana', 'dia'] as VistaCalendario[]).map((v) => (
              <button
                key={v}
                onClick={() => irA({ vista: v })}
                aria-pressed={vista === v}
                className={`px-3 py-1.5 text-sm font-semibold rounded-lg cursor-pointer ${vista === v ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}
              >
                {ETIQUETA_VISTA[v]}
              </button>
            ))}
          </div>
          <button
            onClick={() => setMostrarFiltros((m) => !m)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-sm font-semibold cursor-pointer ${hayFiltrosCalendario(filtros) ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 bg-white text-neutral-700'}`}
          >
            <Filter className="w-4 h-4" /> Filtros{hayFiltrosCalendario(filtros) ? ` (${Object.keys(filtrosAParams(filtros)).length})` : ''}
          </button>
          <DescargarCalendarizacion />
        </div>
      </div>

      {/* Filtros */}
      {mostrarFiltros && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select value={filtros.origen} onChange={(e) => setFiltros({ ...filtros, origen: e.target.value })} className={selectCls} aria-label="Sucursal de origen">
            <option value="">Origen: todas</option>
            {sucursales.map((s) => <option key={s.id} value={String(s.id)}>{s.nombre ?? `Sucursal ${s.id}`}</option>)}
          </select>
          <select value={filtros.destino} onChange={(e) => setFiltros({ ...filtros, destino: e.target.value })} className={selectCls} aria-label="Sucursal de destino">
            <option value="">Destino: todos</option>
            {sucursales.map((s) => <option key={s.id} value={String(s.id)}>{s.nombre ?? `Sucursal ${s.id}`}</option>)}
          </select>
          <select value={filtros.zona} onChange={(e) => setFiltros({ ...filtros, zona: e.target.value })} className={selectCls} aria-label="Zona de origen">
            <option value="">Zona de origen: todas</option>
            {zonas.map((z) => <option key={z.id} value={String(z.id)}>{z.nombre ?? `Zona ${z.id}`}</option>)}
          </select>
          <select value={filtros.estado} onChange={(e) => setFiltros({ ...filtros, estado: e.target.value as FiltrosCalendario['estado'] })} className={selectCls} aria-label="Estado">
            <option value="">Estado: todos</option>
            <option value="calendarizada">Programadas</option>
            <option value="en_transito">En tránsito</option>
            <option value="entregada">Recepcionadas</option>
          </select>
          <select value={filtros.tipo} onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value as FiltrosCalendario['tipo'] })} className={selectCls} aria-label="Tipo">
            <option value="">Tipo: todos</option>
            <option value="venta">Sala de venta</option>
            <option value="evento">Evento</option>
          </select>
          <select value={filtros.encargado} onChange={(e) => setFiltros({ ...filtros, encargado: e.target.value })} className={selectCls} aria-label="Logística asignada">
            <option value="">Logística: todos</option>
            {encargados.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
          <select value={filtros.plazo} onChange={(e) => setFiltros({ ...filtros, plazo: e.target.value as FiltrosCalendario['plazo'] })} className={selectCls} aria-label="Plazo">
            <option value="">Plazo: todos</option>
            <option value="atrasada">Atrasadas</option>
            <option value="fuera_de_plazo">Programadas después de la fecha límite</option>
          </select>
          <label className="flex items-center gap-2 text-sm text-neutral-700 cursor-pointer">
            <input type="checkbox" checked={filtros.soloReprogramadas} onChange={(e) => setFiltros({ ...filtros, soloReprogramadas: e.target.checked })} />
            Solo reprogramadas
          </label>
          {hayFiltrosCalendario(filtros) && (
            <button onClick={() => setFiltros(FILTROS_CALENDARIO_INICIALES)} className="text-sm font-semibold text-neutral-700 hover:underline text-left cursor-pointer">
              Limpiar filtros
            </button>
          )}
        </div>
      )}

      {/* Indicadores del período */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {tarjetasIndicadores.map((t) => (
          <button
            key={t.clave}
            type="button"
            onClick={t.aplicar}
            disabled={!t.aplicar}
            aria-pressed={t.activo}
            className={`text-left rounded-2xl border p-4 ${t.clase} ${t.aplicar ? 'cursor-pointer hover:opacity-90' : 'cursor-default'} ${t.activo ? 'ring-2 ring-offset-1 ring-neutral-900' : ''}`}
          >
            <p className="text-[11px] font-medium uppercase tracking-wider opacity-70">{t.titulo}</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{t.valor}</p>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Por programar */}
        {puedeCalendarizar && (
          <div className="lg:col-span-1">
            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden lg:sticky lg:top-24">
              <div className="p-3 border-b border-neutral-200 bg-neutral-50">
                <h3 className="font-bold text-neutral-900 text-sm flex items-center gap-2">
                  <GripVertical className="w-4 h-4" /> Por programar ({pendientes.length})
                </h3>
                <p className="text-[10px] text-neutral-500 mt-0.5">Arrastra al calendario o usa «Programar» · clic para ver el detalle</p>
              </div>
              <div className="max-h-[560px] overflow-y-auto p-2 space-y-2">
                {pendientes.length === 0 ? (
                  <p className="p-4 text-center text-xs text-neutral-500">No hay solicitudes por programar</p>
                ) : (
                  pendientes.map((s) => (
                    <div
                      key={s.id}
                      draggable={loading !== s.id}
                      onDragStart={(e) => handleDragStart(e, s.id)}
                      onDragEnd={() => { setDraggedId(null); setDropTarget(null); }}
                      onClick={() => setDetalle(s)}
                      title="Clic para ver el detalle · Arrastra al calendario para programar"
                      className={`p-3 rounded-xl border cursor-grab active:cursor-grabbing ${s.tipo_solicitud === 'evento' ? 'bg-fuchsia-50' : 'bg-white'} ${draggedId === s.id ? 'border-neutral-900 ring-2 ring-neutral-900 opacity-60' : s.tipo_solicitud === 'evento' ? 'border-fuchsia-300 hover:border-fuchsia-500' : 'border-neutral-200 hover:border-neutral-300'} ${loading === s.id ? 'opacity-50 pointer-events-none' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-neutral-900">{numero(s)}</span>
                        <TipoChip s={s} />
                      </div>
                      <p className="mt-1 text-xs font-semibold text-neutral-900 truncate" title={ruta(s)}>{ruta(s)}</p>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        {s.estado === 'priorizada' && s.posicion_prioridad !== null && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-neutral-900 text-white">Prioridad #{s.posicion_prioridad}</span>
                        )}
                        {s.estado === 'asignada' && <span className="px-1.5 py-0.5 rounded text-[10px] bg-sky-100 text-sky-800">Asignada</span>}
                        {chips(s)}
                      </div>
                      <p className="mt-1 text-[11px] text-neutral-500 truncate">{s.vehiculos.map((v) => v.patente || v.chasis).join(', ') || 'Sin vehículos'}</p>
                      {s.fecha_limite && (
                        <p className="mt-1 text-[11px] text-neutral-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {ETIQUETA_FECHA_LIMITE}: {formatFecha(s.fecha_limite)}
                        </p>
                      )}
                      {/* Alternativa al arrastre: en pantallas táctiles arrastrar no es confiable. */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const sugerida = diaSeleccionado && diaSeleccionado >= hoy ? diaSeleccionado : hoy;
                          setProgramar({ id: s.id, fecha: sugerida, elegirFecha: true });
                        }}
                        className="mt-2 inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors cursor-pointer"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" /> Programar
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Calendario */}
        <div className={puedeCalendarizar ? 'lg:col-span-3' : 'lg:col-span-4'}>
          <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="flex items-center justify-between gap-2 p-4 border-b border-neutral-200">
              <div className="flex items-center gap-2">
                <button onClick={() => irA({ fecha: desplazar(vista, fecha, -1) })} aria-label="Anterior" className="p-2 rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-100 cursor-pointer">
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button onClick={() => irA({ fecha: hoy })} className="px-3 py-2 rounded-xl border border-neutral-200 text-sm font-semibold text-neutral-700 hover:bg-neutral-100 cursor-pointer">
                  Hoy
                </button>
                <button onClick={() => irA({ fecha: desplazar(vista, fecha, 1) })} aria-label="Siguiente" className="p-2 rounded-xl border border-neutral-200 text-neutral-600 hover:bg-neutral-100 cursor-pointer">
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-neutral-900 text-right">{tituloPeriodo(vista, fecha)}</h2>
            </div>

            {/* Vista mensual */}
            {vista === 'mes' && (
              <>
                <div className="grid grid-cols-7 border-b border-neutral-200">
                  {DIAS_SEMANA.map((d) => <div key={d} className="p-2 text-center text-xs font-semibold text-neutral-500 uppercase">{d}</div>)}
                </div>
                <div className="grid grid-cols-7">
                  {dias.map((dia) => {
                    const lista = porDia[dia] ?? [];
                    const delMes = dia.slice(0, 7) === mesDeReferencia;
                    const atrasados = lista.filter((s) => estadoPlazo(s, hoy) === 'atrasada').length;
                    return (
                      <div
                        key={dia}
                        {...celdaDropProps(dia)}
                        onClick={() => lista.length > 0 && setDiaSeleccionado(dia)}
                        className={`min-h-[84px] p-1.5 border-b border-r border-neutral-100 ${!delMes ? 'bg-neutral-50' : ''} ${dia < hoy ? 'bg-neutral-50/60' : ''} ${dropTarget === dia ? 'bg-blue-100 ring-2 ring-inset ring-blue-400' : ''} ${diaSeleccionado === dia ? 'bg-blue-50 ring-2 ring-inset ring-blue-300' : ''} ${lista.length > 0 ? 'cursor-pointer hover:bg-neutral-50' : ''}`}
                      >
                        <div className={`text-xs font-medium mb-1 w-6 h-6 flex items-center justify-center rounded-full ${dia === hoy ? 'bg-neutral-900 text-white' : delMes ? 'text-neutral-900' : 'text-neutral-400'}`}>
                          {Number(dia.slice(8, 10))}
                        </div>
                        {lista.length > 0 && (
                          <div className="space-y-0.5 text-[10px]">
                            <p className="font-bold text-neutral-900">{lista.length} traslado{lista.length > 1 ? 's' : ''}</p>
                            {atrasados > 0 && <p className="font-semibold text-red-600">{atrasados} atrasado{atrasados > 1 ? 's' : ''}</p>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* Vista semanal: una columna por día */}
            {vista === 'semana' && (
              <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-neutral-100">
                {dias.map((dia, i) => {
                  const lista = porDia[dia] ?? [];
                  return (
                    <div
                      key={dia}
                      {...celdaDropProps(dia)}
                      className={`min-h-[260px] p-2 space-y-2 ${dia < hoy ? 'bg-neutral-50/60' : ''} ${dropTarget === dia ? 'bg-blue-100 ring-2 ring-inset ring-blue-400' : ''}`}
                    >
                      <button
                        onClick={() => setDiaSeleccionado(dia)}
                        className={`w-full flex items-center justify-between text-xs font-semibold rounded-lg px-2 py-1 cursor-pointer ${dia === hoy ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}
                      >
                        <span>{DIAS_SEMANA[i]} {Number(dia.slice(8, 10))}</span>
                        <span>{lista.length}</span>
                      </button>
                      {lista.map((s) => tarjetaCompacta(s))}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Vista diaria */}
            {vista === 'dia' && (
              <div {...celdaDropProps(fecha)} className={dropTarget === fecha ? 'bg-blue-50' : ''}>
                {(porDia[fecha] ?? []).length === 0 ? (
                  <p className="p-10 text-center text-sm text-neutral-400">
                    No hay traslados programados este día{puedeCalendarizar ? '. Arrastra una solicitud aquí para programarla.' : '.'}
                  </p>
                ) : (
                  <div className="divide-y divide-neutral-100">
                    {(porDia[fecha] ?? []).map((s) => tarjetaCompleta(s))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detalle del día (vistas mes y semana) */}
      {vista !== 'dia' && diaSeleccionado && (
        <div ref={panelDiaRef} className="bg-white border border-neutral-200 rounded-2xl overflow-hidden scroll-mt-4">
          <div className="flex items-center justify-between p-4 border-b border-neutral-200 bg-neutral-50">
            <div>
              <h3 className="font-bold text-neutral-900">Traslados del {formatFechaLarga(diaSeleccionado + 'T12:00:00Z')}</h3>
              <p className="text-xs text-neutral-500 mt-0.5">{delDiaSeleccionado.length} traslado{delDiaSeleccionado.length !== 1 ? 's' : ''}</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => irA({ vista: 'dia', fecha: diaSeleccionado })} className="px-3 py-1.5 rounded-lg border border-neutral-300 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 cursor-pointer">
                Ver día
              </button>
              <button onClick={() => setDiaSeleccionado(null)} className="p-2 rounded-lg hover:bg-neutral-200 cursor-pointer" aria-label="Cerrar">
                <X className="w-4 h-4 text-neutral-500" />
              </button>
            </div>
          </div>
          <div className="divide-y divide-neutral-100 max-h-[460px] overflow-y-auto">
            {delDiaSeleccionado.length === 0 ? (
              <p className="p-6 text-sm text-neutral-400">Sin traslados con los filtros actuales.</p>
            ) : (
              delDiaSeleccionado.map((s) => tarjetaCompleta(s))
            )}
          </div>
        </div>
      )}

      {/* Modales */}
      {despachar && (
        <ModalGuiaDespacho
          titulo={`Despachar solicitud ${numero(despachar)}`}
          vehiculos={despachar.vehiculos.map((v) => ({
            id: v.solicitud_vehiculo_id,
            etiqueta: `${v.chasis} · ${v.marca} ${v.modelo}`,
          }))}
          ocupado={loading === despachar.id}
          onCancelar={() => setDespachar(null)}
          onConfirmar={(guias) => {
            const s = despachar;
            void accion(s.id, async () => {
              const res = await despacharSolicitudAction(s.id, guias);
              if (res.success) setDespachar(null);
              return res;
            });
          }}
        />
      )}

      {/* Si la solicitud del aviso no está en lo cargado (otro mes, aún sin priorizar), se abre en consulta. */}
      {solicitudInicialId && !solicitudInicial && <AbrirSolicitudDesdeUrl solicitudId={solicitudInicialId} />}

      {detalle && (
        <SolicitudDetalleModal
          solicitud={detalle}
          vehiculosInventario={[]}
          onClose={() => {
            setDetalle(null);
            window.history.replaceState(null, '', urlSinParametro(window.location.href, 'solicitud'));
          }}
          onMensaje={(tipo, mensaje) => { if (tipo === 'error') void avisar(mensaje, 'No se pudo completar'); }}
          onCancelar={() => {}}
          puedeCancelar={false}
          puedeGestionarVehiculos={false}
          currentUserId={viewer.id}
          currentUserRol={viewer.rol as UserRole}
        />
      )}

      {recibirTarget && (
        <RecepcionModal
          titulo={`Registrar recepción ${numero(recibirTarget)}`}
          subtitulo={ruta(recibirTarget)}
          vehiculos={lineasVehiculos(recibirTarget.vehiculos)}
          permitirFotos
          onCerrar={() => setRecibirTarget(null)}
          onConfirmar={async (datos, fotos) => {
            const { error, aviso } = await recibirSolicitudConFotos(recibirTarget.id, datos, fotos);
            if (error) return error;
            setRecibirTarget(null);
            if (aviso) void avisar(aviso, 'Recepción registrada');
            return null;
          }}
        />
      )}

      {reprogramar && (
        <ReprogramarModal
          subtitulo={ruta(reprogramar.sol)}
          fechaActual={reprogramar.sol.fecha_tentativa_despacho}
          fechaPropuesta={reprogramar.fecha}
          fechaLimite={reprogramar.sol.fecha_limite}
          diasTraslado={diasDeTraslado(reprogramar.sol)}
          empresas={listaEmpresas}
          transporteActual={
            reprogramar.sol.patente_camion
              ? { patente: reprogramar.sol.patente_camion, conductorNombre: reprogramar.sol.conductor_nombre }
              : null
          }
          onEmpresasCambiadas={setListaEmpresas}
          onCerrar={() => setReprogramar(null)}
          onConfirmar={async (nuevaFecha, motivo, transporte) => {
            const result = await recalendarizarSolicitudAction(reprogramar.sol.id, nuevaFecha, motivo, transporte);
            if (!result.success) return result.error ?? 'No se pudo reprogramar.';
            setExito(`Solicitud ${numero(reprogramar.sol)} reprogramada.`);
            setReprogramar(null);
            return null;
          }}
        />
      )}

      {cancelarTarget && (
        <CancelarTransitoModal
          titulo="Cancelar traslado en tránsito"
          subtitulo={ruta(cancelarTarget)}
          sucursales={sucursales.map((s) => ({ id: Number(s.id), nombre: s.nombre }))}
          ubicacionInicial={cancelarTarget.vehiculos[0]?.sucursal_origen ?? cancelarTarget.sucursal}
          onCerrar={() => setCancelarTarget(null)}
          onConfirmar={async (motivo, ubicacion) => {
            const result = await cancelarEnTransitoAction(cancelarTarget.id, motivo, ubicacion);
            if (!result.success) return result.error ?? 'No se pudo cancelar el traslado.';
            setCancelarTarget(null);
            return null;
          }}
        />
      )}

      {programar && (() => {
        const sol = pendientes.find((x) => x.id === programar.id);
        return (
          <ProgramarModal
            subtitulo={sol ? `${numero(sol)} · ${ruta(sol)}` : undefined}
            fecha={programar.fecha}
            elegirFecha={programar.elegirFecha}
            fechaLimite={sol?.fecha_limite ?? null}
            diasTraslado={sol ? diasDeTraslado(sol) : null}
            empresas={listaEmpresas}
            onEmpresasCambiadas={setListaEmpresas}
            onCerrar={() => setProgramar(null)}
            onConfirmar={async (transporte, dia) => {
              const result = await calendarizarSolicitudAction(programar.id, dia, transporte);
              if (!result.success) return result.error ?? 'No se pudo programar el traslado.';
              setExito(sol ? `Solicitud ${numero(sol)} programada.` : 'Traslado programado.');
              setProgramar(null);
              return null;
            }}
          />
        );
      })()}
      {exito && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-3 rounded-xl bg-green-700 text-white text-sm font-semibold shadow-lg"
        >
          {exito}
        </div>
      )}
      {dialogoConfirmacion}
    </div>
  );
}
