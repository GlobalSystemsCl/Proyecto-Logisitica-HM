'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Plus,
  Search,
  CheckCircle2,
  AlertCircle,
  X,
  Eye,
  XCircle,
  ArrowUp,
  Ban,
  Clock,
  PackageCheck,
  Flag,
  BellRing,
  UserCheck,
  Undo2,
  Paperclip,
  Truck,
} from 'lucide-react';
import {
  createSolicitudAction,
  cancelarSolicitudAction,
  getEjecutivosPorSucursalAction,
  recibirSolicitudAction,
  finalizarSolicitudAction,
  registrarRegresoEventoAction,
  insistirSolicitudAction,
  getCooldownInsistenciaAction,
  getCooldownsInsistenciaAction,
  asignarEncargadoAction,
  desasignarEncargadoAction,
  subirDocumentosSolicitudAction,
} from '@/app/actions/solicitudes.actions';
import {
  EstadoSolicitud,
  SolicitudLista,
  TipoSolicitud,
  VehiculoInventario,
} from '@/types/solicitud.types';
import { Sucursal } from '@/types/sucursal.types';
import { formatFecha, hoyISO } from '@/lib/fechas';
import {
  GRUPOS_FILTRO_SOLICITUDES,
  contarPorGrupo,
  coincideBusqueda,
  destinoDeSolicitud,
  estadoEnGrupo,
  filtrarPorGrupo,
  grupoFiltro,
  type GrupoFiltroSolicitud,
} from '@/lib/filtroSolicitudes';
import { UsuarioNombreBoton } from '@/components/usuario-info-modal';
import SolicitudDetalleModal from '@/components/SolicitudDetalleModal';
import BadgeEvento from '@/components/BadgeEvento';
import PanelEjecutivo from '@/components/PanelEjecutivo';
import { confirmacionEntregaCliente, etiquetaEstadoEvento, ETIQUETA_FECHA_LIMITE, ETIQUETA_TIPO_SOLICITUD } from '@/lib/textos';
import { iniciadorId, iniciadorNombre } from '@/lib/iniciador';
import { codigoSolicitud } from '@/lib/codigoSolicitud';
import { tieneUbicacion } from '@/lib/vehiculo';
import { clasificarVenta } from '@/lib/ventaSucursal';
import { ESTADOS_PRE_DESPACHO } from '@/lib/estadosSolicitud';
import { semaforoFechaLimite } from '@/lib/atraso';
import { RegresoEventoModal } from '@/components/ModalesTraslado';
import { errorFechaMinimaEntrega, fechaMinimaEntrega, zonasPorSucursal } from '@/lib/tiemposTraslado';
import { mensajeVehiculoOcupado } from '@/lib/vehiculoOcupado';
import { ACEPTA_DOCUMENTOS, TEXTO_FORMATOS_DOCUMENTO, revisarArchivoElegido } from '@/lib/archivos';
import { useConfirmacion } from '@/components/Confirmacion';
import AbrirSolicitudDesdeUrl from '@/components/AbrirSolicitudDesdeUrl';
import { esClicEnControl } from '@/components/FilaAbreDetalle';

/**
 * Nomenclatura de negocio para los estados.
 * Los valores son los del enum `estado_solicitud` (inmutables en BD).
 */
const estadoConfig: Record<EstadoSolicitud, { label: string; color: string }> = {
  pendiente_aprobacion: { label: 'Pendiente de aprobación', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  aprobada: { label: 'Aprobada', color: 'bg-green-50 text-green-700 border-green-200' },
  pendiente: { label: 'Pendiente', color: 'bg-neutral-100 text-neutral-500 border-neutral-200' },
  priorizada: { label: 'Priorizada', color: 'bg-neutral-200 text-neutral-900 border-neutral-200' },
  asignada: { label: 'Asignada', color: 'bg-white text-neutral-900 border-neutral-400' },
  calendarizada: { label: 'Programada', color: 'bg-white text-neutral-900 border-neutral-900 border-2' },
  despachada: { label: 'Despachada', color: 'bg-sky-50 text-sky-800 border-sky-300' },
  en_transito: { label: 'En tránsito', color: 'bg-neutral-700 text-white border-neutral-700' },
  entregada: { label: 'Recepcionada', color: 'bg-neutral-900 text-white border-neutral-900' },
  finalizada: { label: 'Entregado a cliente', color: 'bg-black text-white border-black ring-2 ring-neutral-300' },
  cancelada: { label: 'Cancelada', color: 'bg-red-50 text-red-700 border-red-200' },
  rechazada: { label: 'Rechazada', color: 'bg-red-50 text-red-700 border-red-200' },
};

/** Labels de UI del tipo de solicitud (el enum `tipo_solicitud` no cambia). */
const tipoLabel = ETIQUETA_TIPO_SOLICITUD;

/** Estados en los que el Ejecutivo puede insistir (pre-despacho operativo). */
const ESTADOS_INSISTIBLES: EstadoSolicitud[] = [
  'pendiente_aprobacion',
  'aprobada',
  'priorizada',
  'asignada',
  'calendarizada',
];

const ESTADOS_TERMINADOS: EstadoSolicitud[] = [
  'entregada',
  'finalizada',
  'cancelada',
  'rechazada',
];

/**
 * Semáforo de atraso según `fecha_limite`:
 *   completada -> flujo terminado, sin marca
 *   normal     -> más de 2 días de margen
 *   proxima    -> vence en ≤ 2 días (borde ámbar)
 *   atrasada   -> venció ayer o antes (borde rojo)
 */
export function getEstadoAtraso(sol: SolicitudLista): 'normal' | 'proxima' | 'atrasada' | 'completada' {
  if (ESTADOS_TERMINADOS.includes(sol.estado)) return 'completada';
  return semaforoFechaLimite(sol.fecha_limite, hoyISO());
}

export const BORDE_ATRASO: Record<'normal' | 'proxima' | 'atrasada' | 'completada', string> = {
  normal: '',
  proxima: 'border-l-4 border-amber-400',
  atrasada: 'border-l-4 border-red-500',
  completada: '',
};

export const CHIP_ATRASO: Record<'normal' | 'proxima' | 'atrasada' | 'completada', { texto: string; clase: string } | null> = {
  normal: null,
  proxima: { texto: 'Vence pronto', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
  atrasada: { texto: 'Atrasada', clase: 'bg-red-50 text-red-700 border-red-200' },
  completada: null,
};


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

interface SolicitudesClientProps {
  solicitudes: SolicitudLista[];
  sucursales: Sucursal[];
  vehiculos: VehiculoInventario[];
  /** Correos de los administradores activos, para el aviso de vehículo ocupado. */
  correosAdministradores?: string[];
  viewer: ViewerInfo;
  /** Sucursal principal + las que encabeza como encargado (`sucursal.usuario_id`). */
  sucursales_asignadas?: Array<{ id: number; nombre: string | null }>;
  /** Grupo de la tabla seleccionado al entrar (`?grupo=` desde los paneles). */
  grupoInicial?: GrupoFiltroSolicitud;
  /** Solicitud cuyo detalle se abre al entrar (`?solicitud=` desde una notificación). */
  solicitudInicialId?: string | null;
}

export default function SolicitudesClient({
  solicitudes,
  sucursales,
  vehiculos,
  correosAdministradores = [],
  viewer,
  sucursales_asignadas = [],
  grupoInicial = 'todas',
  solicitudInicialId = null,
}: SolicitudesClientProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const { confirmar, avisar, dialogoConfirmacion } = useConfirmacion();
  const [filtroEstado, setFiltroEstado] = useState<string>('todos');
  const [grupoActivo, setGrupoActivo] = useState<GrupoFiltroSolicitud>(grupoInicial);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState<SolicitudLista | null>(
    () => (solicitudInicialId ? solicitudes.find((s) => s.id === solicitudInicialId) ?? null : null)
  );
  const [cancelTarget, setCancelTarget] = useState<SolicitudLista | null>(null);
  const [regresoTarget, setRegresoTarget] = useState<SolicitudLista | null>(null);

  const [sucursalSel, setSucursalSel] = useState('');
  const [prevSucursalViewer, setPrevSucursalViewer] = useState<number | null>(viewer.sucursal_id);
  if (prevSucursalViewer !== viewer.sucursal_id) {
    setPrevSucursalViewer(viewer.sucursal_id);
    if ((viewer.rol === 'jefe_local' || viewer.rol === 'ejecutivo') && viewer.sucursal_id) {
      setSucursalSel(String(viewer.sucursal_id));
    }
  }
  const [sucursalDestinoSel, setSucursalDestinoSel] = useState('');
  if (prevSucursalViewer !== viewer.sucursal_id && viewer.rol === 'ejecutivo' && viewer.sucursal_id) {
    setSucursalDestinoSel(String(viewer.sucursal_id));
  }
  const [tipoSel, setTipoSel] = useState<TipoSolicitud>('venta');
  const [fechaLimite, setFechaLimite] = useState('');
  const [selectedVehiculos, setSelectedVehiculos] = useState<Set<string>>(new Set());
  const [direccionEvento, setDireccionEvento] = useState('');
  const [tituloEvento, setTituloEvento] = useState('');
  const [ejecutivoSel, setEjecutivoSel] = useState('');
  const [ejecutivosPorOrigen, setEjecutivosPorOrigen] = useState<{
    origen: number;
    lista: Array<{ id: string; nombre: string; apellido: string }>;
  } | null>(null);

  const [vehiculoSearch, setVehiculoSearch] = useState('');
  const [vehiculoMarca, setVehiculoMarca] = useState('');
  const [vehiculoSucursal, setVehiculoSucursal] = useState<number | ''>('');
  const [vehiculoError, setVehiculoError] = useState(false);
  const [obsCreacion, setObsCreacion] = useState('');
  const [archivosAdjuntos, setArchivosAdjuntos] = useState<File[]>([]);
  const [errorArchivos, setErrorArchivos] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const [motivo, setMotivo] = useState('');

  /** solicitationId -> horas restantes de cooldown de insistencia. */
  const [cooldowns, setCooldowns] = useState<Record<string, number | null>>({});

  const esAdmin = viewer.rol === 'administrador';
  const esEjecutivo = viewer.rol === 'ejecutivo';
  const esJefeLocal = viewer.rol === 'jefe_local';
  const esLogistica = viewer.rol === 'logistica';
  const puedeCrear = esEjecutivo || esJefeLocal || esAdmin;

  const sucursalesParaDestino = useMemo(() => {
    return sucursales;
  }, [sucursales]);

  const sucursalDestinoInfo = useMemo(() => {
    if (!sucursalDestinoSel) return null;
    const suc = sucursales.find((s) => String(s.id) === sucursalDestinoSel);
    if (!suc) return null;
    const disponibles = (suc.slots ?? 0) - (suc.slots_ocupados ?? 0);
    return {
      ...suc,
      disponibles: Math.max(disponibles, 0),
      reservados: suc.slots_reservados || 0,
    };
  }, [sucursalDestinoSel, sucursales]);

  const sucursalesPorId = useMemo(() => {
    const mapa = new Map<number, string | null>();
    sucursales.forEach((s) => mapa.set(s.id, s.nombre));
    return mapa;
  }, [sucursales]);

  const marcasVehiculos = useMemo(() => {
    const marcas = new Set<string>();
    vehiculos.forEach((v) => { if (v.marca) marcas.add(v.marca); });
    return Array.from(marcas).sort((a, b) => a.localeCompare(b));
  }, [vehiculos]);

  const sucursalesVehiculos = useMemo(() => {
    const ids = new Set<number>();
    vehiculos.forEach((v) => { if (v.ubicacion != null) ids.add(v.ubicacion); });
    return Array.from(ids)
      .map((id) => ({ id, nombre: sucursalesPorId.get(id) || `Sucursal #${id}` }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [vehiculos, sucursalesPorId]);

  const sinUbicacion = useMemo(() => vehiculos.filter((v) => !tieneUbicacion(v)).length, [vehiculos]);

  // Cada solicitud lleva un solo vehículo: el conjunto tiene a lo más uno.
  const vehiculoElegido = useMemo(() => {
    const [id] = selectedVehiculos;
    return vehiculos.find((v) => v.id === id) ?? null;
  }, [vehiculos, selectedVehiculos]);

  // R1: una venta cuyo vehículo ya está en la sucursal de destino no lleva traslado.
  const claseVentaForm = clasificarVenta(tipoSel, Number(sucursalDestinoSel) || null, vehiculoElegido?.ubicacion);

  // Tiempos de traslado: la fecha no puede ser anterior a lo que tarda el vehículo en llegar.
  const minimaEntrega = useMemo(() => {
    if (claseVentaForm === 'sin_traslado') return null;
    const destino = tipoSel === 'venta' ? Number(sucursalDestinoSel) || null : Number(sucursalSel) || null;
    return fechaMinimaEntrega(
      [vehiculoElegido?.ubicacion],
      destino,
      zonasPorSucursal(sucursales),
      hoyISO()
    );
  }, [sucursales, tipoSel, sucursalDestinoSel, sucursalSel, vehiculoElegido, claseVentaForm]);

  const vehiculosFiltrados = useMemo(() => {
    const term = vehiculoSearch.trim().toLowerCase();
    return vehiculos.filter((v) => {
      // R6: sin sucursal de origen (en tránsito o container) no se puede pedir.
      if (!tieneUbicacion(v)) return false;
      if (vehiculoMarca && v.marca !== vehiculoMarca) return false;
      if (vehiculoSucursal !== '' && v.ubicacion !== vehiculoSucursal) return false;
      if (term) {
        const patente = (v.patente || '').toLowerCase().includes(term);
        const chasis = (v.chasis || '').toLowerCase().includes(term);
        if (!patente && !chasis) return false;
      }
      return true;
    });
  }, [vehiculos, vehiculoSearch, vehiculoMarca, vehiculoSucursal]);

  /**
   * El servidor ya entrega la lista recortada al alcance del usuario
   * (`SolicitudesService.getSolicitudesFiltradas`). Este filtro solo cubre la
   * vista multi-sucursal del Jefe Local usando `sucursales_asignadas`
   * (principal + N:M) en vez de solo `viewer.sucursal_id`.
   */
  const sucursalesVisibles = useMemo(() => {
    if (viewer.rol !== 'jefe_local') return null;
    const ids = sucursales_asignadas.map((s) => s.id);
    if (ids.length === 0 && viewer.sucursal_id !== null) return [viewer.sucursal_id];
    return ids;
  }, [viewer.rol, viewer.sucursal_id, sucursales_asignadas]);

  /**
   * Opciones del selector "Origen de solicitud". El Jefe de Local solo puede
   * crear desde las sucursales que administra (`sucursalesVisibles`); el
   * administrador ve todas. El servidor lo revalida en `createSolicitudAction`
   * con `validarSucursalJefeLocal`, esto solo evita ofrecer lo que no corresponde.
   */
  const sucursalesOrigen = useMemo(() => {
    if (viewer.rol !== 'jefe_local') return sucursales;
    if (!sucursalesVisibles || sucursalesVisibles.length === 0) return [];
    const set = new Set(sucursalesVisibles);
    return sucursales.filter((s) => set.has(s.id));
  }, [viewer.rol, sucursales, sucursalesVisibles]);

  const visibles = useMemo(() => {
    if (esAdmin || esLogistica || esEjecutivo) return solicitudes;
    if (esJefeLocal) {
      if (!sucursalesVisibles || sucursalesVisibles.length === 0) return [];
      const set = new Set(sucursalesVisibles);
      return solicitudes.filter((s) => set.has(s.sucursal) || (s.sucursal_destino !== null && set.has(s.sucursal_destino)));
    }
    return [];
  }, [solicitudes, esAdmin, esEjecutivo, esJefeLocal, esLogistica, sucursalesVisibles]);

  /**
   * Filtros de la lista, en cascada: grupo de estado (barra de chips con
   * contadores) → estado exacto (select) → texto. El grupo manda porque es el
   * que refleja cómo piensa el usuario; el estado exacto queda para afinar.
   */
  const filtradas = useMemo(() => {
    let lista = filtrarPorGrupo(visibles, grupoActivo);
    if (filtroEstado !== 'todos') {
      lista = lista.filter((s) => s.estado === filtroEstado);
    }
    if (searchTerm.trim()) {
      lista = lista.filter((s) => coincideBusqueda(s, searchTerm));
    }
    return lista;
  }, [visibles, grupoActivo, filtroEstado, searchTerm]);

  const conteo = useMemo(() => contarPorGrupo(visibles), [visibles]);

  /** Al cambiar el grupo, el estado exacto debe seguir siendo válido. */
  function activarGrupo(id: GrupoFiltroSolicitud) {
    setGrupoActivo(id);
    if (filtroEstado !== 'todos' && !estadoEnGrupo(filtroEstado as EstadoSolicitud, id)) {
      setFiltroEstado('todos');
    }
  }

  const pendientesAprobacion = conteo.pendientes;
  const pendientesPorFinalizar = conteo.por_entregar;

  const puedeVerPrioridad = !esEjecutivo;

  function puedeGestionar(sol: SolicitudLista): boolean {
    if (esAdmin) return true;
    if (esEjecutivo) return sol.ejecutivo_id === viewer.id;
    if (esJefeLocal) {
      const set = new Set(sucursalesVisibles ?? []);
      return set.has(sol.sucursal);
    }
    if (esLogistica) return true;
    return false;
  }

  function enSucursalRecepcion(sol: SolicitudLista): boolean {
    const set = new Set(sucursalesVisibles ?? []);
    if (set.size === 0 && viewer.sucursal_id === null) return false;
    if (set.size > 0) {
      return sol.sucursal_destino !== null && sol.sucursal_destino !== undefined
        ? set.has(sol.sucursal_destino)
        : set.has(sol.sucursal);
    }
    return sol.sucursal_destino !== null && sol.sucursal_destino !== undefined
      ? viewer.sucursal_id === sol.sucursal_destino
      : viewer.sucursal_id === sol.sucursal;
  }

  /** JL destino (o admin) recepciona desde `en_transito`. */
  function puedeRecibir(sol: SolicitudLista): boolean {
    if (sol.estado !== 'en_transito') return false;
    if (esAdmin) return true;
    if (esJefeLocal) return enSucursalRecepcion(sol);
    return false;
  }

  function puedeFinalizar(sol: SolicitudLista): boolean {
    if (sol.estado !== 'entregada' || sol.tipo_solicitud === 'evento') return false;
    if (esAdmin) return true;
    if (esJefeLocal) return enSucursalRecepcion(sol);
    if (esEjecutivo) return sol.ejecutivo_id === viewer.id;
    return false;
  }

  /** Evento: el vehículo sigue ocupado hasta registrar a qué sucursal volvió. */
  function puedeRegistrarRegreso(sol: SolicitudLista): boolean {
    if (sol.estado !== 'entregada' || sol.tipo_solicitud !== 'evento') return false;
    if (esEjecutivo) return sol.ejecutivo_id === viewer.id;
    return esAdmin || esLogistica || (esJefeLocal && enSucursalRecepcion(sol));
  }

  /** Logística/admin auto-asignan el encargado desde Aprobada o Priorizada. */
  function puedeAsignarEncargado(sol: SolicitudLista): boolean {
    if (!esAdmin && !esLogistica) return false;
    return sol.estado === 'aprobada' || sol.estado === 'priorizada';
  }

  /** Solo el Ejecutivo, sobre sus propias solicitudes y en estado activo. */
  function puedeInsistir(sol: SolicitudLista): boolean {
    if (!esEjecutivo) return false;
    if (sol.ejecutivo_id !== viewer.id) return false;
    if (!ESTADOS_INSISTIBLES.includes(sol.estado)) return false;
    return (cooldowns[sol.id] ?? null) === null;
  }

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [feedback]);

  /**
   * Candidatos a delegación. La regla de negocio es "ejecutivos de la sucursal
   * origen", así que se recargan cada vez que cambia el origen. El servidor
   * además valida que el jefe pueda operar esa sucursal y que el ejecutivo sea
   * delegable; esta lista es solo la superficie de UI.
   *
   * Se guarda junto al `origen` que la produjo para que una respuesta lenta de
   * una sucursal anterior nunca se muestre bajo la sucursal actual.
   */
  useEffect(() => {
    if (!esJefeLocal) return;
    const origen = Number(sucursalSel);
    if (!Number.isInteger(origen) || origen <= 0) return;
    let cancelled = false;
    async function load() {
      const lista = await getEjecutivosPorSucursalAction(origen);
      if (!cancelled) setEjecutivosPorOrigen({ origen, lista });
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [esJefeLocal, sucursalSel]);

  /**
   * Solo se exponen los ejecutivos descargados para la sucursal origen
   * seleccionada. Con `origen` sin elegir no hay candidatos, y el aviso de
   * "sin ejecutivos" no se muestra hasta que la carga termine.
   */
  const origenDelegacion = Number(sucursalSel);
  const origenValido = Number.isInteger(origenDelegacion) && origenDelegacion > 0;
  const delegationCargada =
    esJefeLocal && origenValido && ejecutivosPorOrigen?.origen === origenDelegacion;
  const ejecutivosDelegables = delegationCargada ? ejecutivosPorOrigen.lista : [];

  /** Carga los cooldowns de insistencia del Ejecutivo (solo para el botón Insistir). */
  useEffect(() => {
    if (!esEjecutivo) return;
    let cancelled = false;
    async function load() {
      const candidatas = solicitudes.filter(
        (s) => s.ejecutivo_id === viewer.id && ESTADOS_INSISTIBLES.includes(s.estado)
      );
      if (candidatas.length === 0) return;
      // QA #2: una sola llamada para todas (antes, una por solicitud y en serie).
      const mapa = await getCooldownsInsistenciaAction(candidatas.map((s) => s.id));
      if (cancelled) return;
      setCooldowns(mapa);
    }
    load();
    return () => { cancelled = true; };
  }, [esEjecutivo, solicitudes, viewer.id]);

  function resetCreateForm() {
    setSucursalSel((esJefeLocal || esEjecutivo) && viewer.sucursal_id ? String(viewer.sucursal_id) : '');
    setSucursalDestinoSel(esEjecutivo && viewer.sucursal_id ? String(viewer.sucursal_id) : '');
    setTipoSel('venta');
    setFechaLimite('');
    setSelectedVehiculos(new Set());
    setVehiculoSearch('');
    setVehiculoMarca('');
    setVehiculoError(false);
    setCreateError(null);
    setObsCreacion('');
    setArchivosAdjuntos([]);
    setErrorArchivos(null);
    setDireccionEvento('');
    setTituloEvento('');
    setEjecutivoSel('');
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (selectedVehiculos.size === 0) {
      setVehiculoError(true);
      setCreateError('Debes seleccionar un vehículo: una solicitud no puede existir sin vehículo.');
      return;
    }
    const errorPlazo = errorFechaMinimaEntrega(fechaLimite, minimaEntrega);
    if (errorPlazo) {
      setCreateError(errorPlazo);
      return;
    }
    setVehiculoError(false);
    setCreateError(null);
    setIsSubmitting(true);
    try {
      const result = await createSolicitudAction({
        sucursal: sucursalSel,
        tipo_solicitud: tipoSel,
        fecha_limite: fechaLimite,
        vehiculo_id: vehiculoElegido?.id,
        sucursal_destino: tipoSel === 'venta' ? sucursalDestinoSel : undefined,
        direccion_evento: tipoSel === 'evento' ? direccionEvento : undefined,
        titulo_evento: tipoSel === 'evento' ? tituloEvento : undefined,
        ejecutivo_id: esJefeLocal && ejecutivoSel ? ejecutivoSel : undefined,
        observacion: obsCreacion.trim() || undefined,
      });
      if (!result.success) {
        setCreateError(result.error || 'Error al crear.');
      } else {
        let uploadError: string | null = null;
        if (archivosAdjuntos.length > 0 && result.solicitudId) {
          const fd = new FormData();
          archivosAdjuntos.forEach((f) => fd.append('archivos', f));
          const up = await subirDocumentosSolicitudAction(result.solicitudId, fd);
          if (!up.success) {
            uploadError = up.error || 'error inesperado';
          }
        }
        setFeedback({
          type: uploadError ? 'error' : 'success',
          message: uploadError
            ? `Solicitud creada, pero no se pudieron subir los archivos: ${uploadError}`
            : result.message || 'Solicitud creada.',
        });
        setIsCreateOpen(false);
        resetCreateForm();
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmarCancelacion() {
    if (!cancelTarget) return;
    setIsSubmitting(true);
    try {
      const result = await cancelarSolicitudAction(cancelTarget.id, motivo);
      if (!result.success) {
        setFeedback({ type: 'error', message: result.error || 'Error.' });
      } else {
        setFeedback({ type: 'success', message: result.message || 'Cancelada.' });
        setCancelTarget(null);
        setMotivo('');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRecibir(sol: SolicitudLista) {
    setIsSubmitting(true);
    try {
      const result = await recibirSolicitudAction(sol.id);
      if (!result.success) {
        setFeedback({ type: 'error', message: result.error || 'Error al marcar como recibida.' });
      } else {
        setFeedback({ type: 'success', message: result.message || 'Solicitud marcada como recibida.' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleFinalizar(sol: SolicitudLista) {
    // QA #42: entregar es irreversible; antes no pedía confirmación en la lista.
    if (!(await confirmar(confirmacionEntregaCliente(codigoSolicitud(sol))))) return;
    setIsSubmitting(true);
    try {
      const result = await finalizarSolicitudAction(sol.id);
      if (!result.success) {
        setFeedback({ type: 'error', message: result.error || 'Error al finalizar.' });
      } else {
        setFeedback({ type: 'success', message: result.message || 'Entrega al cliente registrada.' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const handleInsistir = useCallback(async (sol: SolicitudLista) => {
    setIsSubmitting(true);
    try {
      const result = await insistirSolicitudAction(sol.id);
      if (!result.success) {
        setFeedback({ type: 'error', message: result.error || 'No se pudo registrar la insistencia.' });
      } else {
        setFeedback({ type: 'success', message: result.message || 'Insistencia registrada.' });
      }
      const cd = await getCooldownInsistenciaAction(sol.id);
      setCooldowns((prev) => ({ ...prev, [sol.id]: cd.horas_restantes }));
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  async function handleAsignarEncargado(sol: SolicitudLista) {
    setIsSubmitting(true);
    try {
      const result = await asignarEncargadoAction(sol.id);
      if (!result.success) {
        setFeedback({ type: 'error', message: result.error || 'No se pudo asignar la solicitud.' });
      } else {
        setFeedback({ type: 'success', message: result.message || 'Solicitud asignada.' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSoltar(sol: SolicitudLista) {
    const ok = await confirmar({
      titulo: 'Soltar solicitud',
      mensaje: `La solicitud ${codigoSolicitud(sol)} queda sin Logística asignada y vuelve al final de la cola de su sucursal.`,
      textoConfirmar: 'Soltar',
    });
    if (!ok) return;
    setIsSubmitting(true);
    try {
      const result = await desasignarEncargadoAction(sol.id);
      if (!result.success) {
        setFeedback({ type: 'error', message: result.error || 'No se pudo soltar la solicitud.' });
      } else {
        setFeedback({ type: 'success', message: result.message || 'Solicitud devuelta a la cola.' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  /** Estado, prioridad y atraso de una solicitud: lo comparten la tabla y las tarjetas móviles. */
  function celdaEstado(sol: SolicitudLista) {
    const estado = estadoConfig[sol.estado];
    const chip = CHIP_ATRASO[getEstadoAtraso(sol)];
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {sol.estado === 'rechazada' ? (
          <button
            type="button"
            onClick={() => setDetailTarget(sol)}
            title="Ver el motivo del rechazo"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${estado.color} hover:brightness-95 transition-[filter] cursor-pointer`}
          >
            <XCircle className="w-3.5 h-3.5" />
            {estado.label}
          </button>
        ) : (
          <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold border ${estado.color}`}>
            {etiquetaEstadoEvento(sol.tipo_solicitud, sol.estado) ?? estado.label}
          </span>
        )}
        {puedeVerPrioridad && sol.posicion_prioridad !== null && sol.posicion_prioridad !== undefined && (
          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-neutral-900 text-white">
            #{sol.posicion_prioridad}
          </span>
        )}
        {chip && (
          <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold border ${chip.clase}`}>
            {chip.texto}
          </span>
        )}
        {/* QA #12: el motivo de rechazo o cancelación se ve sin abrir el detalle. */}
        {(sol.estado === 'rechazada' || sol.estado === 'cancelada') && sol.motivo_cancelacion && (
          <span className="basis-full text-[11px] text-red-700 line-clamp-2" title={sol.motivo_cancelacion}>
            {sol.motivo_cancelacion}
          </span>
        )}
      </div>
    );
  }

  /** Acciones de la fila (insistir, asignarse, recibir, entregar), en tabla o en tarjeta. */
  function accionesFila(sol: SolicitudLista, clase: string) {
    return (
      <div className={clase}>
        {esEjecutivo && sol.ejecutivo_id === viewer.id && ESTADOS_INSISTIBLES.includes(sol.estado) && (
          <button
            onClick={() => handleInsistir(sol)}
            disabled={isSubmitting || !puedeInsistir(sol)}
            title={
              cooldowns[sol.id]
                ? `Podrás insistir de nuevo en ${cooldowns[sol.id]}h`
                : 'Pedir avanzar el estado de mi solicitud'
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <BellRing className="w-3.5 h-3.5" />
            {cooldowns[sol.id] ? `Insistir (${cooldowns[sol.id]}h)` : 'Insistir'}
          </button>
        )}
        {puedeAsignarEncargado(sol) && (
          <button
            onClick={() => handleAsignarEncargado(sol)}
            disabled={isSubmitting}
            title="Asignármela"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-neutral-700 border border-neutral-300 hover:border-neutral-900 hover:text-neutral-900 transition-colors cursor-pointer disabled:opacity-40"
          >
            <UserCheck className="w-3.5 h-3.5" /> Asignarme
          </button>
        )}
        {sol.estado === 'asignada' && (esAdmin || esLogistica) && (
          <button
            onClick={() => handleSoltar(sol)}
            disabled={isSubmitting}
            title="Quitar la asignación y devolverla a la cola"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-neutral-700 border border-neutral-300 hover:border-neutral-900 hover:text-neutral-900 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" /> Soltar
          </button>
        )}
        {puedeRecibir(sol) && (
          <button
            onClick={() => handleRecibir(sol)}
            disabled={isSubmitting}
            title="Marcar como recepcionada en destino"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-neutral-700 border border-neutral-300 hover:border-neutral-900 hover:text-neutral-900 transition-colors cursor-pointer disabled:opacity-40"
          >
            <PackageCheck className="w-3.5 h-3.5" /> Recibir
          </button>
        )}
        {puedeRegistrarRegreso(sol) && (
          <button
            onClick={() => setRegresoTarget(sol)}
            disabled={isSubmitting}
            title="Registrar que el vehículo volvió del evento"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-green-700 hover:bg-green-800 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" /> Registrar regreso
          </button>
        )}
        {puedeFinalizar(sol) && (
          <button
            onClick={() => handleFinalizar(sol)}
            disabled={isSubmitting}
            title="Registrar entrega al cliente"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-gradient-to-b from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 shadow-sm ring-1 ring-black/10 transition-all cursor-pointer disabled:opacity-40 active:scale-[0.98]"
          >
            <Flag className="w-3.5 h-3.5" /> Entregar a cliente
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900 flex items-center gap-2">
            <FileText className="w-7 h-7 text-neutral-900" />
            <span>{esEjecutivo ? 'Mis Solicitudes' : 'Gestión de Solicitudes'}</span>
          </h1>
          <p className="text-sm text-neutral-500 mt-1">
            {esEjecutivo
              ? 'Crea tus solicitudes y sigue aquí su estado: pendientes, aprobadas, por entregar y finalizadas.'
              : 'Flujo de traslado de vehículos entre sucursales de H.Motores'}
          </p>
        </div>

        {puedeCrear && (
          <button
            onClick={() => { resetCreateForm(); setIsCreateOpen(true); }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-neutral-900 hover:bg-neutral-700 text-white text-sm font-semibold rounded-xl transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva Solicitud</span>
          </button>
        )}
      </div>

      {esJefeLocal && viewer.sucursal_id === null && (
        <div className="p-4 bg-white border border-neutral-200 rounded-2xl text-sm text-neutral-700 flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 text-neutral-900 shrink-0 mt-0.5" />
          <span>
            Tu cuenta no tiene sucursal asignada. Solicita a un Administrador que te asigne una.
          </span>
        </div>
      )}

      {/* R12: panel del Ejecutivo con un contenedor por acción */}
      {esEjecutivo && (
        <PanelEjecutivo
          solicitudes={solicitudes}
          onRegistrarRegreso={setRegresoTarget}
          onCrearNueva={
            puedeCrear
              ? () => {
                  resetCreateForm();
                  setIsCreateOpen(true);
                }
              : undefined
          }
        />
      )}

      {/* Metric Cards: hacen de acceso directo al filtro de cada grupo. Ejecutivo
          y Jefe de Local no las ven: repetían los contadores de los chips de
          la lista y confundían. */}
      {!esEjecutivo && !esJefeLocal && (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => activarGrupo('todas')}
          aria-pressed={grupoActivo === 'todas'}
          className={`text-left bg-white border rounded-2xl p-5 flex items-center justify-between transition-all cursor-pointer ${
            grupoActivo === 'todas' ? 'border-neutral-900 ring-2 ring-neutral-900' : 'border-neutral-200 hover:border-neutral-400'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">Activas</p>
            <p className="text-3xl font-bold text-neutral-900 mt-1">{conteo.todas}</p>
          </div>
          <div className="w-11 h-11 rounded-xl border border-neutral-300 flex items-center justify-center text-neutral-900">
            <FileText className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => activarGrupo('pendientes')}
          aria-pressed={grupoActivo === 'pendientes'}
          className={`text-left bg-neutral-900 border border-neutral-900 rounded-2xl p-5 flex items-center justify-between transition-all cursor-pointer ${
            grupoActivo === 'pendientes' ? 'ring-2 ring-neutral-400' : 'hover:bg-neutral-800'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-neutral-400 uppercase tracking-wider">Pendientes Aprobación</p>
            <p className="text-3xl font-bold text-white mt-1">{pendientesAprobacion}</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center text-white">
            <Clock className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => activarGrupo('en_curso')}
          aria-pressed={grupoActivo === 'en_curso'}
          className={`text-left bg-white border rounded-2xl p-5 flex items-center justify-between transition-all cursor-pointer ${
            grupoActivo === 'en_curso' ? 'border-neutral-900 ring-2 ring-neutral-900' : 'border-neutral-200 hover:border-neutral-400'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider">En Curso</p>
            <p className="text-3xl font-bold text-neutral-400 mt-1">{conteo.en_curso}</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-neutral-100 flex items-center justify-center text-neutral-400">
            {puedeVerPrioridad ? (
              <ArrowUp className="w-5 h-5" />
            ) : (
              <Truck className="w-5 h-5" />
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => activarGrupo('por_entregar')}
          aria-pressed={grupoActivo === 'por_entregar'}
          className={`text-left bg-emerald-600 border border-emerald-600 rounded-2xl p-5 flex items-center justify-between transition-all cursor-pointer ${
            grupoActivo === 'por_entregar' ? 'ring-2 ring-emerald-300' : 'hover:bg-emerald-700'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-emerald-100 uppercase tracking-wider">Por entregar</p>
            <p className="text-3xl font-bold text-white mt-1">{pendientesPorFinalizar}</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center text-white">
            <Flag className="w-5 h-5" />
          </div>
        </button>
      </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-5 rounded-2xl border transition-all ${
            feedback.type === 'success'
              ? 'bg-neutral-900 border-neutral-900 text-white'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-6 h-6 text-white shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
              )}
              <p className="font-bold text-base">{feedback.message}</p>
            </div>
            <button
              onClick={() => setFeedback(null)}
              className={`p-1 rounded-lg cursor-pointer ${
                feedback.type === 'success'
                  ? 'text-neutral-300 hover:text-white hover:bg-white/10'
                  : 'text-red-400 hover:text-red-700 hover:bg-red-100'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Filters: chips de grupo (con contador) + búsqueda + estado exacto */}
      <div id="lista" className="bg-white border border-neutral-200 rounded-2xl p-4 flex flex-col gap-4 scroll-mt-6">
        <div
          role="group"
          aria-label="Filtrar solicitudes por estado"
          className="flex flex-wrap items-center gap-2"
        >
          {GRUPOS_FILTRO_SOLICITUDES.map((grupo) => {
            const activo = grupoActivo === grupo.id;
            const cantidad = conteo[grupo.id];
            return (
              <button
                key={grupo.id}
                type="button"
                onClick={() => activarGrupo(grupo.id)}
                aria-pressed={activo}
                title={grupo.descripcion}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-sm font-semibold transition-all cursor-pointer ${
                  activo
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-white text-neutral-600 border-neutral-300 hover:border-neutral-900 hover:text-neutral-900'
                }`}
              >
                {grupo.label}
                <span
                  className={`text-xs font-bold px-1.5 py-0.5 rounded-full ${
                    activo ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-500'
                  }`}
                >
                  {cantidad}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-4 justify-between items-center">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input
              type="text"
              placeholder="Buscar por sucursal, N° (101-15), ejecutivo, patente..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900"
            />
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <label className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Estado:</label>
            <select
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              className="flex-1 sm:flex-none bg-white border border-neutral-300 rounded-xl px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
            >
              <option value="todos">Todos</option>
              {(Object.keys(estadoConfig) as EstadoSolicitud[]).filter((est) => estadoEnGrupo(est, grupoActivo)).map((est) => (
                <option key={est} value={est}>
                  {estadoConfig[est].label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Tarjetas (móvil y tablet): la tabla de 9 columnas deja las acciones fuera de la pantalla */}
      <div className="lg:hidden bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-sm">
        {filtradas.length === 0 ? (
          <p className="py-8 px-4 text-center text-sm text-neutral-400">
            {visibles.length === 0
              ? 'Todavía no tienes solicitudes.'
              : `No hay solicitudes en "${grupoFiltro(grupoActivo).label}".`}
          </p>
        ) : (
          <ul className="divide-y divide-neutral-200">
            {filtradas.map((sol) => (
              <li
                key={sol.id}
                onClick={(e) => !esClicEnControl(e) && setDetailTarget(sol)}
                className={`p-4 space-y-3 cursor-pointer ${BORDE_ATRASO[getEstadoAtraso(sol)]}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setDetailTarget(sol)}
                    className="min-w-0 text-left cursor-pointer"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-neutral-900">{codigoSolicitud(sol)}</span>
                      {sol.tipo_solicitud === 'evento' ? (
                        <BadgeEvento tamano="sm" />
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-white text-neutral-600 border border-neutral-300">
                          {tipoLabel[sol.tipo_solicitud]}
                        </span>
                      )}
                    </span>
                    <span className="block mt-1 text-sm font-semibold text-neutral-900 break-words">
                      {destinoDeSolicitud(sol)}
                    </span>
                  </button>
                  <button
                    onClick={() => setDetailTarget(sol)}
                    title="Ver detalle"
                    aria-label="Ver detalle"
                    className="p-2.5 -m-1 shrink-0 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer"
                  >
                    <Eye className="w-5 h-5" />
                  </button>
                </div>

                {celdaEstado(sol)}

                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <div>
                    <dt className="text-neutral-400">Creación</dt>
                    <dd className="text-neutral-700">{formatFecha(sol.fecha_creacion)}</dd>
                  </div>
                  <div>
                    <dt className="text-neutral-400">{ETIQUETA_FECHA_LIMITE}</dt>
                    <dd className="text-neutral-700">{formatFecha(sol.fecha_limite)}</dd>
                  </div>
                  {iniciadorNombre(sol) && (
                    <div className="col-span-2">
                      <dt className="text-neutral-400">Iniciada por</dt>
                      <dd className="text-neutral-700">
                        <UsuarioNombreBoton usuarioId={iniciadorId(sol)} nombre={iniciadorNombre(sol)} muted />
                      </dd>
                    </div>
                  )}
                </dl>

                {accionesFila(sol, 'flex flex-wrap gap-2 empty:hidden')}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Table */}
      <div className="hidden lg:block bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-xs uppercase font-semibold text-neutral-500 tracking-wider">
                <th className="py-3.5 px-4">Solicitud</th>
                <th className="py-3.5 px-4">Destino</th>
                <th className="py-3.5 px-4">Estado</th>
                <th className="py-3.5 px-4">Iniciada por</th>
                <th className="py-3.5 px-4">Tipo</th>
                <th className="py-3.5 px-4">Creación</th>
                <th className="py-3.5 px-4">{ETIQUETA_FECHA_LIMITE}</th>
                <th className="py-3.5 px-4 text-right">Acciones</th>
                <th className="py-3.5 px-4 text-right">Ver</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 text-sm">
              {filtradas.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-neutral-400">
                    {visibles.length === 0
                      ? 'Todavía no tienes solicitudes.'
                      : `No hay solicitudes en "${grupoFiltro(grupoActivo).label}".`}
                  </td>
                </tr>
              ) : (
                filtradas.map((sol) => {
                  const destino = destinoDeSolicitud(sol);
                  const atraso = getEstadoAtraso(sol);
                  return (
                    <tr
                      key={sol.id}
                      // QA #8: clic en cualquier parte de la fila abre el detalle.
                      onClick={(e) => !esClicEnControl(e) && setDetailTarget(sol)}
                      className={`cursor-pointer hover:bg-neutral-50 transition-colors ${BORDE_ATRASO[atraso]}`}
                    >
                      <td className="py-3.5 px-4">
                        <p className="font-mono text-xs font-bold text-neutral-900 uppercase">
                          {codigoSolicitud(sol)}
                        </p>
                        {sol.tipo_solicitud === 'evento' ? (
                          <span className="flex mt-1"><BadgeEvento tamano="sm" /></span>
                        ) : (
                          <span className="inline-flex mt-0.5 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-white text-neutral-600 border border-neutral-300">
                            {tipoLabel[sol.tipo_solicitud]}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs text-neutral-600 max-w-[200px] truncate" title={destino}>
                        {destino}
                      </td>

                      <td className="py-3.5 px-4">
                        {celdaEstado(sol)}
                      </td>

                      <td className="py-3.5 px-4 text-xs text-neutral-600">
                        {iniciadorNombre(sol) ? (
                          <UsuarioNombreBoton usuarioId={iniciadorId(sol)} nombre={iniciadorNombre(sol)} muted />
                        ) : (
                          '—'
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        {sol.tipo_solicitud === 'evento' ? (
                          <BadgeEvento />
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-neutral-50 text-neutral-700 border border-neutral-300">
                            {tipoLabel[sol.tipo_solicitud]}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs text-neutral-500">{formatFecha(sol.fecha_creacion)}</td>
                      <td className="py-3.5 px-4 text-xs text-neutral-500">{formatFecha(sol.fecha_limite)}</td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {accionesFila(sol, 'flex items-center justify-end gap-1.5')}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => setDetailTarget(sol)}
                          title="Ver detalle"
                          className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Nueva Solicitud */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between p-6 border-b border-neutral-200 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-neutral-900 flex items-center justify-center text-white">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-neutral-900">
                    {tipoSel === 'evento' ? 'Nueva solicitud de evento' : 'Nueva solicitud de sala de venta'}
                  </h2>
                  <p className="text-xs text-neutral-500">
                    {esJefeLocal
                      ? 'Se creará como Aprobada directamente'
                      : 'Queda Pendiente de Aprobación por el Jefe de Local'}
                  </p>
                </div>
              </div>
              <button onClick={() => setIsCreateOpen(false)} className="text-neutral-400 hover:text-neutral-900 p-1 rounded-lg hover:bg-neutral-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-4 overflow-y-auto">
              {/* Sucursal Origen (el Ejecutivo crea siempre desde su propia sucursal) */}
              {!esEjecutivo && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Origen de solicitud *</label>
                  <select
                    required
                    value={sucursalSel}
                    onChange={(e) => { setSucursalSel(e.target.value); setSucursalDestinoSel(''); setEjecutivoSel(''); }}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                  >
                    <option value="">Selecciona una sucursal...</option>
                    {sucursalesOrigen.map((suc) => (
                      <option key={suc.id} value={String(suc.id)}>{suc.nombre}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Tipo y Fecha */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Tipo *</label>
                  <select
                    value={tipoSel}
                    onChange={(e) => setTipoSel(e.target.value as TipoSolicitud)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                  >
                    <option value="venta">Sala de venta</option>
                    <option value="evento">Evento</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">{ETIQUETA_FECHA_LIMITE} *</label>
                  <input
                    type="date"
                    required
                    min={minimaEntrega?.fecha ?? hoyISO()}
                    value={fechaLimite}
                    onChange={(e) => setFechaLimite(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                  {minimaEntrega && (
                    <p className={`text-xs ${fechaLimite && fechaLimite < minimaEntrega.fecha ? 'text-red-700' : 'text-neutral-500'}`}>
                      Desde el {formatFecha(minimaEntrega.fecha)} por el traslado del vehículo ({minimaEntrega.detalle}).
                    </p>
                  )}
                </div>
              </div>

              {/* Sucursal Destino (solo venta) */}
              {tipoSel === 'venta' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Sucursal Destino *</label>
                  {esEjecutivo ? (
                    <input
                      type="text"
                      disabled
                      value={sucursales.find((s) => s.id === viewer.sucursal_id)?.nombre || `Sucursal #${viewer.sucursal_id}`}
                      className="w-full px-3 py-2 bg-neutral-100 border border-neutral-300 rounded-xl text-sm text-neutral-500 cursor-not-allowed"
                    />
                  ) : (
                    <select
                      required
                      value={sucursalDestinoSel}
                      onChange={(e) => { setSucursalDestinoSel(e.target.value); if (createError) setCreateError(null); }}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    >
                      <option value="">Selecciona destino...</option>
                      {sucursalesParaDestino.map((suc) => {
                        const disp = (suc.slots ?? 0) - (suc.slots_ocupados ?? 0);
                        return (
                          <option key={suc.id} value={String(suc.id)}>
                            {suc.nombre} — {Math.max(disp, 0)} slots disponibles
                          </option>
                        );
                      })}
                    </select>
                  )}
                  {sucursalDestinoInfo && (
                    <div className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg bg-neutral-50 text-neutral-600 border border-neutral-200">
                      <span className="font-medium">
                        Disponibles: {sucursalDestinoInfo.disponibles} / {sucursalDestinoInfo.slots ?? 0}
                      </span>
                      {sucursalDestinoInfo.reservados > 0 && (
                        <span className="text-neutral-500">
                          · {sucursalDestinoInfo.reservados} reservad{sucursalDestinoInfo.reservados !== 1 ? 'os' : 'o'}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Evento fields */}
              {tipoSel === 'evento' && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Título del Evento *</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      placeholder="Nombre del evento..."
                      value={tituloEvento}
                      onChange={(e) => setTituloEvento(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Dirección del Evento *</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      placeholder="Dirección..."
                      value={direccionEvento}
                      onChange={(e) => setDireccionEvento(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>
                </>
              )}

              {/* Asignar ejecutivo (solo jefe_local) */}
              {esJefeLocal && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">
                    Asignar a Ejecutivo (opcional)
                  </label>
                  <select
                    value={ejecutivoSel}
                    onChange={(e) => setEjecutivoSel(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                  >
                    <option value="">Sin ejecutivo — Yo me encargo</option>
                    {ejecutivosDelegables.map((ej) => (
                      <option key={ej.id} value={ej.id}>{ej.nombre} {ej.apellido}</option>
                    ))}
                  </select>
                  {esJefeLocal && !origenValido && (
                    <p className="text-[11px] text-neutral-500">
                      Elige el origen para ver a quién puedes delegar.
                    </p>
                  )}
                  {delegationCargada && ejecutivosDelegables.length === 0 && (
                    <p className="text-[11px] text-neutral-500">
                      No hay ejecutivos activos en esta sucursal: te encargas tú.
                    </p>
                  )}
                </div>
              )}

              {/* Vehículos */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Reservar Vehículo * (solo uno)</label>
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${selectedVehiculos.size > 0 ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-500'} px-2 py-0.5 rounded-lg`}>
                    {selectedVehiculos.size} seleccionado{selectedVehiculos.size === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                    <input
                      type="text"
                      placeholder="Buscar por patente o chasis..."
                      value={vehiculoSearch}
                      onChange={(e) => setVehiculoSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 bg-white border border-neutral-300 rounded-xl text-xs text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>
                  <select
                    value={vehiculoSucursal}
                    onChange={(e) => setVehiculoSucursal(e.target.value === '' ? '' : Number(e.target.value))}
                    className="px-2.5 py-1.5 bg-white border border-neutral-300 rounded-xl text-xs text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                  >
                    <option value="">Todas las sucursales</option>
                    {sucursalesVehiculos.map((s) => (
                      <option key={s.id} value={s.id}>{s.nombre}</option>
                    ))}
                  </select>
                  <select
                    value={vehiculoMarca}
                    onChange={(e) => setVehiculoMarca(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-neutral-300 rounded-xl text-xs text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                  >
                    <option value="">Todas las marcas</option>
                    {marcasVehiculos.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>

                {sinUbicacion > 0 && (
                  <p className="text-[11px] text-neutral-500">
                    {sinUbicacion} vehículo(s) sin sucursal de origen (en tránsito o container) no aparecen: no se pueden pedir hasta que Logística les asigne una sucursal.
                  </p>
                )}

                <div className={`max-h-44 overflow-y-auto border rounded-xl divide-y divide-neutral-200 ${vehiculoError && selectedVehiculos.size === 0 ? 'border-red-300 bg-red-50/30' : 'border-neutral-300'}`}>
                  {vehiculos.length === 0 ? (
                    <p className="p-3 text-xs text-neutral-400 italic">
                      No hay vehículos en el inventario. Solicita a un administrador que incorpore vehículos.
                    </p>
                  ) : vehiculosFiltrados.length === 0 ? (
                    <p className="p-3 text-xs text-neutral-400 italic">
                      No hay vehículos que coincidan con la búsqueda.
                    </p>
                  ) : (
                    vehiculosFiltrados.map((v) => (
                      <label
                        key={v.id}
                        // Punto 8: un vehículo ocupado no se elige; al tocarlo se explica en qué solicitud está.
                        onClick={
                          v.reservado_en_activa
                            ? (e) => {
                                e.preventDefault();
                                void avisar(mensajeVehiculoOcupado(v, correosAdministradores), 'Vehículo ocupado');
                              }
                            : undefined
                        }
                        className={`flex items-center gap-2.5 px-3 py-2 text-sm ${
                          v.reservado_en_activa ? 'opacity-45 cursor-help' : 'cursor-pointer hover:bg-neutral-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={v.reservado_en_activa}
                          checked={selectedVehiculos.has(v.id)}
                          onChange={(e) => {
                            // Un solo vehículo por solicitud: elegir otro reemplaza al anterior.
                            setSelectedVehiculos(new Set(e.target.checked ? [v.id] : []));
                            if (createError) setCreateError(null);
                          }}
                          className={`accent-neutral-900 ${v.reservado_en_activa ? 'pointer-events-none' : ''}`}
                        />
                        <span className="font-mono font-bold text-neutral-900 text-xs">{v.patente}</span>
                        <span className="text-xs text-neutral-500 truncate">{v.chasis} · {v.marca} {v.modelo}{v.anio ? ` · ${v.anio}` : ''}</span>
                        <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-neutral-50 border border-neutral-200 text-[10px] font-semibold text-neutral-600 shrink-0">
                          {sucursalesPorId.get(v.ubicacion ?? -1) || 'Sin sucursal'}
                        </span>
                        {v.reservado_en_activa && (
                          <span className="text-[10px] font-semibold text-neutral-400 uppercase shrink-0">Ocupado</span>
                        )}
                      </label>
                    ))
                  )}
                </div>

                {/* QA #9: los avisos van bajo la lista; arriba la desplazaban y el siguiente clic caía en otro vehículo. */}
                {claseVentaForm === 'sin_traslado' && (
                  <p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                    El vehículo elegido ya está en la sucursal de destino: no requiere traslado. Al aprobarse, la solicitud
                    quedará lista para entregar al cliente, sin pasar por Logística.
                  </p>
                )}

                {vehiculoError && selectedVehiculos.size === 0 && (
                  <p className="text-xs text-red-600 font-medium flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5" /> Selecciona un vehículo para poder crear la solicitud.
                  </p>
                )}
              </div>

              {/* Observación al crear */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Observación (opcional)</label>
                <textarea
                  rows={2}
                  placeholder="Comentarios o notas sobre la solicitud..."
                  value={obsCreacion}
                  onChange={(e) => setObsCreacion(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 resize-none"
                />
              </div>

              {/* Adjuntar archivos / imágenes (opcional) */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Adjuntar archivos o imágenes (opcional)</label>
                <label className="flex items-center gap-2 px-3 py-2.5 border border-dashed border-neutral-400 hover:border-neutral-900 rounded-xl cursor-pointer text-sm text-neutral-600 hover:text-neutral-900 transition-colors">
                  <Paperclip className="w-4 h-4 shrink-0" />
                  <span>{archivosAdjuntos.length > 0 ? `${archivosAdjuntos.length} archivo(s) seleccionado(s)` : 'Seleccionar archivos...'}</span>
                  <input
                    type="file"
                    multiple
                    accept={ACEPTA_DOCUMENTOS}
                    className="hidden"
                    onChange={(e) => {
                      // QA #3: se descartan al tiro los archivos no permitidos, antes de crear la solicitud.
                      const files = e.target.files ? Array.from(e.target.files) : [];
                      const errores = files.map((f) => revisarArchivoElegido(f.name, f.size)).filter((m): m is string => m !== null);
                      const validos = files.filter((f) => revisarArchivoElegido(f.name, f.size) === null);
                      setArchivosAdjuntos((prev) => [...prev, ...validos]);
                      setErrorArchivos(errores.length > 0 ? errores.join(' ') : null);
                      e.target.value = '';
                    }}
                  />
                </label>
                {archivosAdjuntos.length > 0 && (
                  <ul className="space-y-1.5">
                    {archivosAdjuntos.map((f, idx) => (
                      <li key={`${f.name}-${idx}`} className="flex items-center gap-2 px-3 py-1.5 bg-neutral-50 border border-neutral-200 rounded-lg text-xs text-neutral-700">
                        <Paperclip className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        <span className="truncate">{f.name}</span>
                        <span className="text-neutral-400 shrink-0">{(f.size / 1024).toFixed(0)} KB</span>
                        <button
                          type="button"
                          onClick={() => setArchivosAdjuntos((prev) => prev.filter((_, i) => i !== idx))}
                          className="ml-auto text-neutral-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Quitar ${f.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {errorArchivos && (
                  <p role="alert" className="text-xs text-red-600">
                    {errorArchivos}
                  </p>
                )}
                <p className="text-[11px] text-neutral-400">{TEXTO_FORMATOS_DOCUMENTO}</p>
              </div>

              <div className={`p-3 border rounded-xl flex items-start gap-2.5 text-xs ${esJefeLocal ? 'bg-green-50 border-green-200 text-green-700' : 'bg-neutral-50 border-neutral-200 text-neutral-600'}`}>
                {esJefeLocal ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-green-600" />
                    <span>La solicitud se creará como <strong>Aprobada</strong> directamente porque la creas tú como Jefe de Local.</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4 shrink-0 mt-0.5 text-neutral-900" />
                    <span>La solicitud quedará como <strong>Pendiente de Aprobación</strong>. El Jefe de Local la aprobará y podrá aceptar o modificar la fecha límite de entrega propuesta que indicaste.</span>
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-neutral-200">
                {createError && (
                  <div className="flex-1 flex items-start gap-2 px-3 py-2 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{createError}</span>
                  </div>
                )}
                <button type="button" onClick={() => setIsCreateOpen(false)} className="px-4 py-2 text-sm font-semibold text-neutral-600 hover:text-neutral-900 rounded-xl hover:bg-neutral-100 cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !!createError}
                  className="px-5 py-2 text-sm font-semibold text-white bg-neutral-900 hover:bg-neutral-700 active:bg-black rounded-xl disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? 'Creando...' : 'Crear Solicitud'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Detalle de Solicitud */}
      {detailTarget && (
        <SolicitudDetalleModal
          solicitud={detailTarget}
          vehiculosInventario={vehiculos}
          onClose={() => setDetailTarget(null)}
          onMensaje={(tipo, mensaje) =>
            // QA #46: con el detalle abierto, el error se muestra encima, no en la página.
            tipo === 'error' ? void avisar(mensaje, 'No se pudo completar') : setFeedback({ type: tipo, message: mensaje })
          }
          onCancelar={(sol) => {
            setMotivo('');
            setDetailTarget(null);
            setCancelTarget(sol);
          }}
          puedeCancelar={ESTADOS_PRE_DESPACHO.includes(detailTarget.estado) && puedeGestionar(detailTarget)}
          puedeGestionarVehiculos={!esEjecutivo && puedeGestionar(detailTarget)}
          currentUserId={viewer.id}
          currentUserRol={viewer.rol}
          onCrearNueva={
            puedeCrear
              ? () => {
                  setDetailTarget(null);
                  resetCreateForm();
                  setIsCreateOpen(true);
                }
              : undefined
          }
        />
      )}

      {regresoTarget && (
        <RegresoEventoModal
          subtitulo={`${codigoSolicitud(regresoTarget)} · ${regresoTarget.titulo_evento ?? 'Evento'}`}
          sucursales={sucursales.map((s) => ({ id: s.id, nombre: s.nombre ?? null }))}
          ubicacionInicial={regresoTarget.vehiculos[0]?.sucursal_origen ?? regresoTarget.sucursal}
          onCerrar={() => setRegresoTarget(null)}
          onConfirmar={async (ubicacionId) => {
            const result = await registrarRegresoEventoAction(regresoTarget.id, ubicacionId);
            if (!result.success) return result.error ?? 'No se pudo registrar el regreso.';
            setRegresoTarget(null);
            setFeedback({ type: 'success', message: result.message || 'Regreso registrado.' });
            return null;
          }}
        />
      )}

      {/* Modal: Cancelar con Motivo */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-md shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-neutral-900 flex items-center justify-center text-white shrink-0">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-neutral-900">Cancelar Solicitud</h2>
                  <p className="text-sm text-neutral-500 font-mono uppercase">
                    {codigoSolicitud(cancelTarget)} · {cancelTarget.sucursal_nombre}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-600 uppercase tracking-wider">Motivo de Cancelación *</label>
                <textarea
                  required
                  rows={3}
                  minLength={5}
                  placeholder="Explica brevemente el motivo (mínimo 5 caracteres)..."
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  disabled={isSubmitting}
                  className="px-4 py-2 text-sm font-semibold text-neutral-600 hover:text-neutral-900 rounded-xl hover:bg-neutral-100 cursor-pointer disabled:opacity-50"
                >
                  Volver
                </button>
                <button
                  type="button"
                  onClick={handleConfirmarCancelacion}
                  disabled={isSubmitting || motivo.trim().length < 5}
                  className="px-5 py-2 text-sm font-semibold text-white bg-neutral-900 hover:bg-neutral-700 rounded-xl disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? 'Cancelando...' : 'Confirmar Cancelación'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {dialogoConfirmacion}
      {/* El jefe de la sucursal de salida la consulta desde el aviso, aunque no esté en su lista. */}
      {solicitudInicialId && !solicitudes.some((s) => s.id === solicitudInicialId) && (
        <AbrirSolicitudDesdeUrl solicitudId={solicitudInicialId} />
      )}
    </div>
  );
}
