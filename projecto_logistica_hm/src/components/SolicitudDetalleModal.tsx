'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Car,
  MapPin,
  ArrowUp,
  User,
  Loader2,
  Building2,
  Phone,
  Plus,
  Mail,
  FileText,
  Ban,
  Trash2,
  Download,
  Eye,
  X as IconoCerrar,
  UploadCloud,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { ESTADOS_PRE_DESPACHO } from '@/lib/estadosSolicitud';
import {
  cambiarVehiculoAction,
  agregarObservacionAction,
  getObservacionesAction,
  getAuditoriaAction,
  getUsuarioDetalleAction,
  getDocumentosSolicitudAction,
  getVistasPreviasDocumentosAction,
  subirDocumentosSolicitudAction,
  eliminarDocumentoSolicitudAction,
  descargarDocumentoSolicitudAction,
} from '@/app/actions/solicitudes.actions';
import {
  EstadoSolicitud,
  SolicitudLista,
  VehiculoInventario,
  ObservacionEntry,
  AuditoriaEntry,
  DocumentoSolicitud,
} from '@/types/solicitud.types';
import { VehiculoAsociado } from '@/types/sucursal.types';
import { ROL_LABEL, UserRole, UsuarioDetalle } from '@/types/auth.types';
import { formatFecha } from '@/lib/fechas';
import { codigoSolicitud } from '@/lib/codigoSolicitud';
import { extraerMotivoRechazo } from '@/lib/motivoRechazo';
import { UsuarioNombreBoton } from '@/components/usuario-info-modal';
import { ETIQUETA_FECHA_LIMITE, etiquetaTipoSolicitud, etiquetaEstadoEvento } from '@/lib/textos';
import { origenSolicitud } from '@/lib/origenSolicitud';
import { DESCRIPCION_DISPONIBILIDAD, ETIQUETA_DISPONIBILIDAD, tieneUbicacion } from '@/lib/vehiculo';
import { ACEPTA_DOCUMENTOS, admiteVistaPrevia, esImagen, TEXTO_FORMATOS_DOCUMENTO } from '@/lib/archivos';
import { admiteInteraccion, MENSAJE_SOLICITUD_CERRADA } from '@/lib/estadosSolicitud';
import { iniciadorId, iniciadorNombre } from '@/lib/iniciador';
import { formatearRut } from '@/lib/rut';
import { formatearPatente } from '@/lib/patente';
import BadgeEvento from '@/components/BadgeEvento';
import { useConfirmacion } from '@/components/Confirmacion';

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


function formatTamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getResponsableId(sol: SolicitudLista): string | null {
  if (sol.logistica_id) return sol.logistica_id;
  if (sol.jefe_local_id) return sol.jefe_local_id;
  if (sol.ejecutivo_id) return sol.ejecutivo_id;
  return null;
}

function getResponsableNombre(sol: SolicitudLista): string | null {
  return sol.logistica_nombre || sol.jefe_local_nombre || sol.ejecutivo_nombre || null;
}

function getResponsableRol(sol: SolicitudLista): string | null {
  if (sol.logistica_id) return 'Logística';
  if (sol.jefe_local_id) return 'Jefe de Local';
  if (sol.ejecutivo_id) return 'Ejecutivo';
  return null;
}

function getTimelineInfo(a: AuditoriaEntry): { label: string; dotClass: string; textClass: string } {
  const estadoNuevo = (a.valor_nuevo as { estado?: string } | null)?.estado;
  const accion = a.accion === 'despacho' && estadoNuevo === 'calendarizada' ? 'despacho_revertido' : a.accion;
  const map: Record<string, { label: string; dotClass: string; textClass: string }> = {
    crear: { label: 'Pendiente', dotClass: 'border-2 border-amber-400 bg-white', textClass: 'text-amber-600' },
    solicitud_creada: { label: 'Pendiente', dotClass: 'border-2 border-amber-400 bg-white', textClass: 'text-amber-600' },
    aprobar: { label: 'Aprobada', dotClass: 'bg-green-500', textClass: 'text-green-600' },
    priorizar: { label: 'Priorizada', dotClass: 'border-2 border-blue-500 bg-white', textClass: 'text-blue-600' },
    asignar: { label: 'Asignada', dotClass: 'bg-blue-500', textClass: 'text-blue-600' },
    asignar_logistica: { label: 'Asignada', dotClass: 'bg-blue-500', textClass: 'text-blue-600' },
    calendarizar: { label: 'Programada', dotClass: 'bg-emerald-500', textClass: 'text-emerald-600' },
    despachar: { label: 'Despachada', dotClass: 'bg-sky-500', textClass: 'text-sky-600' },
    inicio_transito: { label: 'En tránsito', dotClass: 'bg-neutral-700', textClass: 'text-neutral-700' },
    recibir: { label: 'Recepcionada', dotClass: 'bg-neutral-800', textClass: 'text-neutral-800' },
    finalizar: { label: 'Entregado a cliente', dotClass: 'bg-black', textClass: 'text-neutral-900' },
    cancelar: { label: 'Cancelada', dotClass: 'bg-red-500', textClass: 'text-red-600' },
    rechazar: { label: 'Rechazada', dotClass: 'bg-red-500', textClass: 'text-red-600' },
    insistencia: { label: 'Insistencia', dotClass: 'bg-amber-400', textClass: 'text-amber-600' },
    agregar_vehiculo: { label: 'Vehículo agregado', dotClass: 'bg-neutral-400', textClass: 'text-neutral-600' },
    quitar_vehiculo: { label: 'Vehículo retirado', dotClass: 'bg-neutral-400', textClass: 'text-neutral-600' },
    observacion: { label: 'Observación', dotClass: 'bg-neutral-400', textClass: 'text-neutral-600' },
    delegacion: { label: 'Delegada', dotClass: 'bg-blue-500', textClass: 'text-blue-600' },
    subir_documento: { label: 'Documento subido', dotClass: 'bg-neutral-400', textClass: 'text-neutral-600' },
    eliminar_documento: { label: 'Documento eliminado', dotClass: 'bg-neutral-400', textClass: 'text-neutral-600' },
    creacion: { label: 'Solicitud creada', dotClass: 'border-2 border-neutral-900 bg-white', textClass: 'text-neutral-900' },
    // Acciones con el nombre con que las registra SolicitudesService.
    aprobacion: { label: 'Aprobada', dotClass: 'bg-green-500', textClass: 'text-green-600' },
    rechazo: { label: 'Rechazada', dotClass: 'bg-red-500', textClass: 'text-red-600' },
    priorizacion: { label: 'Priorizada', dotClass: 'border-2 border-blue-500 bg-white', textClass: 'text-blue-600' },
    asignacion_logistica: { label: 'Encargado de Logística asignado', dotClass: 'bg-blue-500', textClass: 'text-blue-600' },
    calendarizacion: { label: 'Programada', dotClass: 'bg-emerald-500', textClass: 'text-emerald-600' },
    recalendarizacion: { label: 'Reprogramada', dotClass: 'bg-purple-500', textClass: 'text-purple-600' },
    cambio_transporte: { label: 'Cambio de transporte', dotClass: 'bg-purple-500', textClass: 'text-purple-600' },
    cambio_vehiculo: { label: 'Vehículo cambiado', dotClass: 'bg-neutral-400', textClass: 'text-neutral-600' },
    regreso_evento: { label: 'Regreso del evento', dotClass: 'bg-black', textClass: 'text-black' },
    desasignacion_logistica: { label: 'Soltada por Logística', dotClass: 'border-2 border-blue-500 bg-white', textClass: 'text-blue-600' },
    descalendarizacion: { label: 'Programación quitada', dotClass: 'border-2 border-emerald-500 bg-white', textClass: 'text-emerald-700' },
    despacho: { label: 'Despachada', dotClass: 'bg-sky-500', textClass: 'text-sky-600' },
    despacho_revertido: { label: 'Despacho revertido', dotClass: 'border-2 border-sky-500 bg-white', textClass: 'text-sky-700' },
    entrega: { label: 'Recepcionada', dotClass: 'bg-neutral-800', textClass: 'text-neutral-800' },
    finalizacion: { label: 'Entregado a cliente', dotClass: 'bg-black', textClass: 'text-neutral-900' },
    CAMBIO_ESTADO: { label: 'Cancelada', dotClass: 'bg-red-500', textClass: 'text-red-600' },
    cancelacion_transito: { label: 'Cancelada en tránsito', dotClass: 'bg-red-500', textClass: 'text-red-600' },
  };
  return map[accion] || { label: accion, dotClass: 'bg-neutral-400', textClass: 'text-neutral-600' };
}

function getTimelineDescription(a: AuditoriaEntry): string | null {
  const val = a.valor_nuevo as Record<string, unknown> | null;
  switch (a.accion) {
    case 'crear':
    case 'solicitud_creada':
      return 'Solicitud creada y enviada para revisión';
    case 'aprobar':
    case 'aprobacion':
      return 'Solicitud aprobada para traslado';
    case 'priorizar':
    case 'priorizacion': {
      const pos = val?.posicion_prioridad;
      return pos != null ? `Prioridad asignada: ${pos}` : 'Solicitud priorizada';
    }
    case 'asignar':
    case 'asignar_logistica':
      return 'Asignada al área de Logística';
    case 'calendarizar':
    case 'calendarizacion': {
      const fecha = val?.fecha_tentativa_despacho;
      return fecha ? `Fecha estimada de traslado: ${formatFecha(String(fecha))}` : 'Traslado programado';
    }
    case 'descalendarizacion':
      return 'Devuelta a la cola de prioridades';
    case 'despacho':
      return val?.estado === 'calendarizada'
        ? 'El vehículo no salió: vuelve a quedar programada'
        : `Vehículo despachado desde la sucursal de origen${val?.numero_guia ? `. Guía ${String(val.numero_guia)}` : ''}${
            val?.patente_camion ? `, camión ${formatearPatente(String(val.patente_camion))}` : ''
          }`;
    case 'recalendarizacion': {
      const fecha = val?.fecha_tentativa_despacho;
      const motivo = val?.motivo;
      return `${fecha ? `Nueva fecha de traslado: ${formatFecha(String(fecha))}` : 'Traslado reprogramado'}${motivo ? `. Motivo: ${String(motivo)}` : ''}`;
    }
    case 'cambio_transporte':
      return `Nuevo camión o transportista; la fecha se mantiene${val?.motivo ? `. Motivo: ${String(val.motivo)}` : ''}`;
    case 'regreso_evento':
      return 'El vehículo volvió del evento y quedó disponible';
    case 'cambio_vehiculo':
      return 'Se reemplazó el vehículo de la solicitud';
    case 'desasignacion_logistica':
      return 'Devuelta a la cola de prioridades, sin encargado';
    case 'asignacion_logistica':
      return 'Se asignó el encargado de Logística';
    case 'CAMBIO_ESTADO':
    case 'cancelacion_transito': {
      const motivo = val?.motivo;
      return motivo ? `Motivo: ${String(motivo)}` : 'Solicitud cancelada';
    }
    case 'inicio_transito':
      return 'Inicio de ruta confirmado: vehículo(s) en tránsito';
    case 'entrega':
      return 'Recibido en la sucursal destino';
    case 'recibir':
      return 'Recibido en destino';
    case 'finalizacion':
    case 'finalizar':
      return 'Entregado al cliente final';
    case 'cancelar': {
      const motivo = val?.motivo_cancelacion;
      return motivo ? `Motivo: ${String(motivo)}` : 'Solicitud cancelada';
    }
    case 'rechazo':
    case 'rechazar': {
      const motivo = val?.motivo;
      return motivo ? `Solicitud rechazada. Motivo: ${String(motivo)}` : 'Solicitud rechazada';
    }
    case 'insistencia': {
      const mensaje = val?.mensaje;
      return mensaje
        ? `El Ejecutivo insistió: ${String(mensaje)}`
        : 'El Ejecutivo insistió en avanzar el estado de su solicitud';
    }
    case 'subir_documento': {
      const nombre = val?.nombre_archivo;
      return nombre ? `Documento subido: ${String(nombre)}` : 'Documento subido';
    }
    case 'eliminar_documento':
      return 'Documento eliminado';
    case 'delegacion':
      return 'El Jefe de Local delego la solicitud en un Ejecutivo';
    case 'creacion':
      return (a.valor_nuevo as { descripcion?: string } | null)?.descripcion ?? 'Solicitud creada';
    default:
      return null;
  }
}

/**
 * La creación no queda en la auditoría de la solicitud: se arma una entrada
 * con la fecha de creación y su autor para que el historial parta desde ahí.
 * El autor es `creado_por` (quien la inició); en solicitudes anteriores a esa
 * columna, quien registró la delegación o la deducción de `lib/iniciador`.
 */
/**
 * createSolicitud registra "delegacion" siempre que hay ejecutivo, también
 * cuando el propio ejecutivo crea la solicitud: esa fila no es una delegación.
 */
function esAutoDelegacion(a: AuditoriaEntry): boolean {
  const ejecutivo = (a.valor_nuevo as { ejecutivo_id?: string } | null)?.ejecutivo_id;
  return a.accion === 'delegacion' && Boolean(ejecutivo) && ejecutivo === a.usuario_id;
}

function entradaCreacion(sol: SolicitudLista, auditoria: AuditoriaEntry[]): AuditoriaEntry | null {
  if (auditoria.some((a) => a.accion === 'crear' || a.accion === 'solicitud_creada')) return null;
  const delegacion = auditoria.find((a) => a.accion === 'delegacion' && !esAutoDelegacion(a));
  const autorId = sol.creado_por ?? delegacion?.usuario_id ?? iniciadorId(sol);
  const autorNombre = sol.creado_por
    ? sol.creado_por_nombre ?? null
    : delegacion
      ? delegacion.usuario_nombre ?? null
      : iniciadorNombre(sol);
  const descripcion = delegacion
    ? `Solicitud creada por el Jefe de Local y asignada a ${sol.ejecutivo_nombre ?? 'un Ejecutivo'}`
    : autorId && autorId === sol.ejecutivo_id
      ? 'Solicitud creada y enviada a aprobación del Jefe de Local'
      : autorId && autorId === sol.jefe_local_id
        ? 'Solicitud creada por el Jefe de Local (queda aprobada)'
        : 'Solicitud creada';
  return {
    id: `creacion-${sol.id}`,
    usuario_id: autorId ?? '',
    usuario_nombre: autorNombre,
    entidad: 'solicitud',
    entidad_id: sol.id,
    accion: 'creacion',
    valor_anterior: null,
    valor_nuevo: { descripcion },
    created_at: sol.fecha_creacion,
  } as AuditoriaEntry;
}

function getUserRoleFromSolicitud(userId: string, sol: SolicitudLista): string {
  if (sol.logistica_id === userId) return 'Logística';
  if (sol.jefe_local_id === userId) return 'Jefe de Local';
  if (sol.ejecutivo_id === userId) return 'Ejecutivo';
  return '';
}

interface SolicitudDetalleModalProps {
  solicitud: SolicitudLista;
  vehiculosInventario: VehiculoInventario[];
  onClose: () => void;
  onMensaje: (tipo: 'success' | 'error', mensaje: string) => void;
  onCancelar: (sol: SolicitudLista) => void;
  puedeCancelar: boolean;
  puedeGestionarVehiculos: boolean;
  currentUserId: string;
  currentUserRol: UserRole;
  /** Sin comentarios ni adjuntos nuevos (jefe de la sucursal de salida). */
  soloLectura?: boolean;
  /** Abre el formulario de nueva solicitud. Se ofrece cuando la solicitud fue rechazada. */
  onCrearNueva?: () => void;
  /** Botones propios de la vista que abre el detalle (p. ej. Aprobar / Rechazar en Aprobaciones), junto a Cancelar. */
  acciones?: ReactNode;
}

export default function SolicitudDetalleModal({
  solicitud,
  vehiculosInventario,
  onClose,
  onMensaje,
  onCancelar,
  puedeCancelar,
  puedeGestionarVehiculos,
  currentUserId,
  currentUserRol,
  soloLectura = false,
  onCrearNueva,
  acciones,
}: SolicitudDetalleModalProps) {
  const [detailTab, setDetailTab] = useState<'info' | 'historial' | 'obs' | 'docs'>('info');
  const { confirmar, dialogoConfirmacion } = useConfirmacion();
  const [observaciones, setObservaciones] = useState<ObservacionEntry[]>([]);
  const [auditoria, setAuditoria] = useState<AuditoriaEntry[]>([]);
  const [responsableDetalle, setResponsableDetalle] = useState<UsuarioDetalle | null>(null);
  const [documentos, setDocumentos] = useState<DocumentoSolicitud[]>([]);
  // QA #52: miniaturas de imágenes y vista de PDF (enlaces firmados, sin descarga).
  const [vistas, setVistas] = useState<Record<string, string>>({});
  const [imagenAmpliada, setImagenAmpliada] = useState<DocumentoSolicitud | null>(null);
  const clavePrevias = documentos.filter((d) => admiteVistaPrevia(d.tipo_mime)).map((d) => d.id).join(',');
  useEffect(() => {
    if (detailTab !== 'docs' || !clavePrevias) return;
    let cancelado = false;
    getVistasPreviasDocumentosAction(solicitud.id).then((urls) => {
      if (!cancelado) setVistas(urls);
    });
    return () => {
      cancelado = true;
    };
  }, [detailTab, clavePrevias, solicitud.id]);
  useEffect(() => {
    if (!imagenAmpliada) return;
    function alPresionar(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setImagenAmpliada(null);
    }
    document.addEventListener('keydown', alPresionar, true);
    return () => document.removeEventListener('keydown', alPresionar, true);
  }, [imagenAmpliada]);
  const [obsText, setObsText] = useState('');
  const [nuevoVehiculoId, setNuevoVehiculoId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [vehiculosLocal, setVehiculosLocal] = useState<VehiculoAsociado[]>(solicitud.vehiculos);
  const fileDocRef = useRef<HTMLInputElement | null>(null);
  // Id de la solicitud cuyos datos (observaciones, auditoría, documentos) ya llegaron.
  const [cargadoId, setCargadoId] = useState<string | null>(null);
  const cargando = cargadoId !== solicitud.id;

  const [prevSolicitudId, setPrevSolicitudId] = useState(solicitud.id);
  if (prevSolicitudId !== solicitud.id) {
    setPrevSolicitudId(solicitud.id);
    setVehiculosLocal(solicitud.vehiculos);
    setDetailTab('info');
    setObsText('');
    setNuevoVehiculoId('');
    setDocumentos([]);
  }

  // QA #6: Escape cierra el detalle, salvo que haya otro modal abierto encima.
  const overlayRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function alPresionar(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const capas = document.querySelectorAll('div.fixed.inset-0');
      if (capas[capas.length - 1] !== overlayRef.current) return;
      onClose();
    }
    document.addEventListener('keydown', alPresionar);
    return () => document.removeEventListener('keydown', alPresionar);
  }, [onClose]);

  /** La cola de prioridad es interna: el Ejecutivo no debe verla (#14). */
  const puedeVerPrioridad = currentUserRol !== 'ejecutivo';

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const responsableId = getResponsableId(solicitud);
      const [obs, audit, detalleResp, docs] = await Promise.all([
        getObservacionesAction(solicitud.id),
        getAuditoriaAction(solicitud.id),
        responsableId ? getUsuarioDetalleAction(responsableId, solicitud.id) : Promise.resolve(null),
        getDocumentosSolicitudAction(solicitud.id),
      ]);
      if (!cancelled) {
        setObservaciones(obs);
        setAuditoria(audit);
        setResponsableDetalle(detalleResp);
        setDocumentos(docs);
        setCargadoId(solicitud.id);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [solicitud]);

  // Más reciente primero; la creación siempre cierra la línea de tiempo.
  const creacion = entradaCreacion(solicitud, auditoria);
  const historial = [
    ...[...auditoria].filter((a) => !esAutoDelegacion(a)).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    ...(creacion ? [creacion] : []),
  ];

  // Se compara por chasis: muchos vehículos no tienen patente y comparar por
  // patente (null === null) ocultaba todos los demás sin patente. R6: solo los
  // que tienen sucursal de origen.
  const vehiculosParaCambiar = vehiculosInventario
    .filter((v) => !v.reservado_en_activa && tieneUbicacion(v))
    .filter((v) => !vehiculosLocal.some((adj) => adj.chasis === v.chasis));

  const puedeCambiarVehiculo =
    puedeGestionarVehiculos && ESTADOS_PRE_DESPACHO.includes(solicitud.estado) && vehiculosLocal.length === 1;

  async function handleCambiarVehiculo() {
    const actual = vehiculosLocal[0];
    const nuevo = vehiculosInventario.find((v) => v.id === nuevoVehiculoId);
    if (!actual || !nuevo || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await cambiarVehiculoAction(actual.solicitud_vehiculo_id, nuevo.id);
      if (!result.success) {
        onMensaje('error', result.error || 'No se pudo cambiar el vehículo.');
        return;
      }
      onMensaje('success', result.message || 'Vehículo cambiado.');
      setVehiculosLocal([
        {
          ...actual,
          patente: nuevo.patente,
          chasis: nuevo.chasis,
          marca: nuevo.marca,
          modelo: nuevo.modelo,
          anio: nuevo.anio,
          color: nuevo.color,
          numero_guia: null,
        },
      ]);
      setNuevoVehiculoId('');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAgregarObservacion() {
    if (!obsText.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await agregarObservacionAction(solicitud.id, obsText);
      if (!result.success) {
        onMensaje('error', result.error || 'Error.');
      } else {
        setObsText('');
        const updated = await getObservacionesAction(solicitud.id);
        setObservaciones(updated);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function puedeEliminarDoc(doc: DocumentoSolicitud): boolean {
    if (soloLectura) return false;
    return currentUserRol === 'administrador' || currentUserRol === 'logistica' || doc.subido_por === currentUserId;
  }

  async function handleSubirDocs(files: FileList | null) {
    if (!files || files.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('archivos', f));
      const result = await subirDocumentosSolicitudAction(solicitud.id, fd);
      if (!result.success) {
        onMensaje('error', result.error || 'Error al subir documentos.');
      } else {
        onMensaje('success', result.message || 'Documentos subidos.');
        setDocumentos(await getDocumentosSolicitudAction(solicitud.id));
      }
    } finally {
      setIsSubmitting(false);
      if (fileDocRef.current) fileDocRef.current.value = '';
    }
  }

  async function handleDescargarDoc(doc: DocumentoSolicitud) {
    const result = await descargarDocumentoSolicitudAction(doc.id);
    if (!result.success || !result.url) {
      onMensaje('error', result.error || 'Error al descargar el documento.');
      return;
    }
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }

  async function handleEliminarDoc(doc: DocumentoSolicitud) {
    if (isSubmitting) return;
    if (!(await confirmar({ titulo: 'Eliminar documento', mensaje: `¿Eliminar el documento "${doc.nombre_archivo}"? Esta acción no se puede deshacer.`, textoConfirmar: 'Eliminar', peligro: true }))) return;
    setIsSubmitting(true);
    try {
      const result = await eliminarDocumentoSolicitudAction(doc.id);
      if (!result.success) {
        onMensaje('error', result.error || 'Error al eliminar el documento.');
      } else {
        onMensaje('success', 'Documento eliminado.');
        setDocumentos((prev) => prev.filter((d) => d.id !== doc.id));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const destino =
    solicitud.tipo_solicitud === 'venta'
      ? solicitud.sucursal_destino_nombre || `#${solicitud.sucursal_destino}`
      : solicitud.titulo_evento || '—';
  // Venta desde la sucursal: el vehículo ya está en el destino, la sucursal se muestra una vez.
  const mismaSucursal = solicitud.tipo_solicitud === 'venta' && origenSolicitud(solicitud) === destino;

  /**
   * El motivo de rechazo vive en la observación con prefijo `[RECHAZO]` (no hay
   * columna propia). Cuando el estado es `rechazada` pero no aparece la
   * observación —solicitudes históricas— se avisa en vez de ocultar el panel.
   */
  const esRechazada = solicitud.estado === 'rechazada';
  const abierta = !soloLectura && admiteInteraccion(solicitud.estado);
  const rechazo = esRechazada ? extraerMotivoRechazo(observaciones) : null;

  return (
    <div ref={overlayRef} role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/40 backdrop-blur-sm animate-in fade-in">
      {/* En móvil todo el modal desplaza junto: cabecera, franja y pestañas no se comen el alto. */}
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-5xl shadow-2xl overflow-y-auto sm:overflow-hidden max-h-[94vh] sm:max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>

        {/* Top Header */}
        <div className="px-5 sm:px-8 pt-5 sm:pt-6 pb-5 border-b border-neutral-200 shrink-0">
          <div className="flex items-center justify-between gap-3 mb-4 sm:mb-5">
            <button
              onClick={onClose}
              className="flex items-center gap-1.5 -ml-2 px-2 py-2 rounded-lg text-sm text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver</span>
            </button>
            <p className="hidden sm:block text-sm font-bold tracking-widest text-neutral-900 uppercase">
              Detalle de Solicitud
            </p>
            {/* Acciones */}
            <div className="flex items-center gap-2">
              {acciones}
              {puedeCancelar && (
                <button
                  onClick={() => onCancelar(solicitud)}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-neutral-300 rounded-xl text-sm font-medium text-neutral-700 hover:border-neutral-400 hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <Ban className="w-4 h-4" /> Cancelar
                </button>
              )}
            </div>
          </div>

          {/* Title + badge */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-1">
            <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900">
              Solicitud {codigoSolicitud(solicitud)}
            </h1>
            <span className={`inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${estadoConfig[solicitud.estado].color}`}>
              {etiquetaEstadoEvento(solicitud.tipo_solicitud, solicitud.estado) ?? estadoConfig[solicitud.estado].label}
            </span>
            {solicitud.tipo_solicitud === 'evento' && <BadgeEvento tamano="lg" />}
          </div>
          <p className="text-sm text-neutral-500">
            {etiquetaTipoSolicitud(solicitud.tipo_solicitud)} · Creada el {formatFecha(solicitud.fecha_creacion)}
            {solicitud.ejecutivo_nombre && (
              <>
                {' por '}
                <UsuarioNombreBoton usuarioId={solicitud.ejecutivo_id} nombre={solicitud.ejecutivo_nombre} muted />
              </>
            )}
          </p>
        </div>

        {/* Motivo de rechazo: visible en la parte superior y en todas las pestañas */}
        {esRechazada && (
          <div className="mx-5 sm:mx-8 mt-5 mb-1 shrink-0 rounded-2xl border border-red-300 bg-red-50 p-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                <XCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-bold text-red-900">
                  Solicitud rechazada
                </p>
                <p className="text-xs font-semibold text-red-700 uppercase tracking-wider mt-2 mb-1.5">
                  Motivo del rechazo
                </p>
                {rechazo ? (
                  <>
                    <p className="text-base text-red-900 leading-relaxed">
                      {rechazo.motivo}
                    </p>
                    <p className="text-xs text-red-700 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {rechazo.usuario_nombre ? (
                        <UsuarioNombreBoton
                          usuarioId={rechazo.usuario_id}
                          nombre={`${rechazo.usuario_nombre} (Jefe de Local)`}
                          muted
                        />
                      ) : (
                        <span>Jefe de Local</span>
                      )}
                      <span aria-hidden>·</span>
                      <span>{formatFecha(rechazo.created_at)}</span>
                    </p>
                  </>
                ) : cargando ? (
                  <p className="text-base text-red-900/70 leading-relaxed animate-pulse">
                    Cargando el motivo del rechazo…
                  </p>
                ) : (
                  <p className="text-base text-red-900 leading-relaxed">
                    Esta solicitud fue rechazada, pero el motivo no quedó registrado en el sistema.
                  </p>
                )}
                <p className="text-xs text-red-700 mt-3 leading-relaxed">
                  El rechazo es definitivo y no admite apelación. Si aún necesitas el vehículo,
                  crea una nueva solicitud.
                </p>
                {onCrearNueva && (
                  <button
                    type="button"
                    onClick={onCrearNueva}
                    className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Crear nueva solicitud
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Info Cards Strip */}
        {/* QA #13: la franja se ajusta en varias líneas en vez de mostrar una barra horizontal. */}
        <div className="px-5 sm:px-8 py-5 border-b border-neutral-200 shrink-0">
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 lg:flex lg:flex-wrap lg:gap-6">
            {/* Vehicle */}
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                <Car className="w-5 h-5 text-amber-600" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-neutral-400 font-medium">Vehículo</p>
                <p className="text-sm font-bold text-neutral-900">
                  {vehiculosLocal.length > 0 ? vehiculosLocal[0].patente : '—'}
                </p>
                <p className="text-[11px] text-neutral-500">
                  {vehiculosLocal.length > 0
                    ? [vehiculosLocal[0].marca, vehiculosLocal[0].modelo, vehiculosLocal[0].anio].filter(Boolean).join(' ')
                    : 'Sin vehículo'}
                </p>
              </div>
            </div>
            <div className="hidden lg:block w-px bg-neutral-200 self-stretch" />
            {/* Origin */}
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5 text-amber-600" />
              </div>
              <div className="min-w-0">
                {/* QA #38: el origen es de donde sale el vehículo; la sucursal que pide se muestra aparte si difiere. */}
                <p className="text-[11px] text-neutral-400 font-medium">{mismaSucursal ? 'Sucursal' : 'Sale de'}</p>
                <p className="text-sm font-bold text-neutral-900">{origenSolicitud(solicitud)}</p>
                {origenSolicitud(solicitud) !== (solicitud.sucursal_nombre || `Sucursal ${solicitud.sucursal}`) && (
                  <p className="text-[11px] text-neutral-500">Pedida por {solicitud.sucursal_nombre || `#${solicitud.sucursal}`}</p>
                )}
                {mismaSucursal && <p className="text-[11px] text-neutral-500">El vehículo ya está en esta sucursal</p>}
              </div>
            </div>
            {!mismaSucursal && (
            <>
            <div className="hidden lg:block w-px bg-neutral-200 self-stretch" />
            {/* Destination */}
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5 text-amber-600" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-neutral-400 font-medium">Destino</p>
                <p className="text-sm font-bold text-neutral-900">
                  {destino}
                </p>
                {solicitud.tipo_solicitud === 'evento' && solicitud.direccion_evento && (
                  <p className="text-[11px] text-neutral-500">{solicitud.direccion_evento}</p>
                )}
              </div>
            </div>
            </>
            )}
            <div className="hidden lg:block w-px bg-neutral-200 self-stretch" />
            {/* Priority (oculta para el Ejecutivo) */}
            {puedeVerPrioridad && (
              <>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                    <ArrowUp className="w-5 h-5 text-amber-600" />
                  </div>
                  <div>
                    <p className="text-[11px] text-neutral-400 font-medium">Prioridad</p>
                    <p className="text-sm font-bold text-neutral-900">
                      {solicitud.posicion_prioridad ?? '—'}
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      {solicitud.posicion_prioridad != null
                        ? (solicitud.posicion_prioridad <= 2 ? 'Alta' : solicitud.posicion_prioridad <= 5 ? 'Media' : 'Baja')
                        : 'Sin asignar'}
                    </p>
                  </div>
                </div>
                <div className="hidden lg:block w-px bg-neutral-200 self-stretch" />
              </>
            )}
            {/* Logística asignada (logistica_id) */}
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-sky-50 border border-sky-200 flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5 text-sky-700" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-neutral-400 font-medium">Logística asignada</p>
                <p className="text-sm font-bold text-neutral-900">
                  {solicitud.logistica_nombre ? (
                    <UsuarioNombreBoton usuarioId={solicitud.logistica_id} nombre={solicitud.logistica_nombre} />
                  ) : (
                    <span className="text-neutral-400 italic text-xs">Sin asignar</span>
                  )}
                </p>
                <p className="text-[11px] text-neutral-500">Logística</p>
              </div>
            </div>
            <div className="hidden lg:block w-px bg-neutral-200 self-stretch" />
            {/* Contacto actual: Logística, jefe de local o ejecutivo según la etapa */}
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-neutral-200 flex items-center justify-center shrink-0">
                <User className="w-5 h-5 text-neutral-600" />
              </div>
              <div>
                <p className="text-xs text-neutral-400 font-medium">Contacto actual</p>
                <p className="text-sm font-bold text-neutral-900">
                  {solicitud.logistica_nombre || solicitud.jefe_local_nombre || solicitud.ejecutivo_nombre ? (
                    <UsuarioNombreBoton usuarioId={getResponsableId(solicitud)} nombre={getResponsableNombre(solicitud)} />
                  ) : (
                    '—'
                  )}
                </p>
                <p className="text-[11px] text-neutral-500">
                  {solicitud.logistica_nombre ? 'Logística' : solicitud.jefe_local_nombre ? 'Jefe de Local' : solicitud.ejecutivo_nombre ? 'Ejecutivo' : ''}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-5 sm:px-8 border-b border-neutral-200 shrink-0">
          <div className="flex gap-6 sm:gap-8 overflow-x-auto">
            {(['info', 'historial', 'obs', 'docs'] as const).map((tab) => {
              const labels = { info: 'Información', historial: 'Historial', obs: 'Observaciones', docs: 'Documentos' };
              return (
                <button
                  key={tab}
                  onClick={() => setDetailTab(tab)}
                  className={`py-3.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                    detailTab === tab
                      ? 'border-neutral-900 text-neutral-900'
                      : 'border-transparent text-neutral-400 hover:text-neutral-600'
                  }`}
                >
                  {labels[tab]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Content */}
        <div className="sm:overflow-y-auto flex-1 p-5 sm:p-8">
          {/* === INFO TAB === */}
          {detailTab === 'info' && (
            <div className="space-y-6">
              {solicitud.tipo_solicitud === 'evento' && (
                <div className="p-4 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
                  <div className="text-sm"><strong className="text-neutral-500 uppercase text-xs">Título:</strong> <span className="text-neutral-900 ml-1">{solicitud.titulo_evento || '—'}</span></div>
                  <div className="text-sm"><strong className="text-neutral-500 uppercase text-xs">Dirección:</strong> <span className="text-neutral-900 ml-1">{solicitud.direccion_evento || '—'}</span></div>
                </div>
              )}

              {solicitud.estado === 'cancelada' && solicitud.motivo_cancelacion && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
                  <strong>Motivo de cancelación:</strong> {solicitud.motivo_cancelacion}
                </div>
              )}

              {/* Fechas de planificación */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4">
                  <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">Creación</p>
                  <p className="text-sm text-neutral-900 font-medium">{formatFecha(solicitud.fecha_creacion)}</p>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4">
                  <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">Fecha estimada</p>
                  <p className="text-sm text-neutral-900 font-medium">{formatFecha(solicitud.fecha_tentativa_despacho)}</p>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4">
                  <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">{ETIQUETA_FECHA_LIMITE}</p>
                  <p className="text-sm text-neutral-900 font-medium">{formatFecha(solicitud.fecha_limite)}</p>
                </div>
              </div>

              {/* Trazabilidad de fechas del flujo (DEV 2) */}
              <div className="border border-neutral-200 rounded-xl overflow-hidden">
                <p className="px-4 py-2.5 bg-neutral-50 border-b border-neutral-200 text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">
                  Trazabilidad del flujo
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-neutral-200">
                  {[
                    { label: 'Fecha de confirmación', value: solicitud.fecha_confirmacion },
                    { label: 'Fecha de despacho', value: solicitud.fecha_despacho },
                    { label: 'Inicio de tránsito', value: solicitud.fecha_inicio_transito },
                    { label: 'Fecha de recepción', value: solicitud.fecha_recepcion },
                    // QA #13: "Fecha de entrega" (fecha_entrega) se guarda igual que la recepción; se quitó por duplicada.
                    { label: solicitud.tipo_solicitud === 'evento' ? 'Regreso del evento' : 'Entrega a cliente', value: solicitud.fecha_entrega_cliente },
                  ].map((f) => (
                    <div key={f.label} className="bg-white px-4 py-3">
                      <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">{f.label}</p>
                      <p className="text-sm text-neutral-900 font-medium mt-0.5">{formatFecha(f.value)}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4">
                  <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">Iniciada por</p>
                  <p className="text-sm text-neutral-900 font-medium">
                    {iniciadorNombre(solicitud) ? (
                      <UsuarioNombreBoton usuarioId={iniciadorId(solicitud)} nombre={iniciadorNombre(solicitud)} />
                    ) : (
                      <span className="text-neutral-400 italic">Sin asignar</span>
                    )}
                  </p>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4">
                  <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">Jefe de Local</p>
                  <p className="text-sm text-neutral-900 font-medium">
                    {solicitud.jefe_local_nombre ? (
                      <UsuarioNombreBoton usuarioId={solicitud.jefe_local_id} nombre={solicitud.jefe_local_nombre} />
                    ) : (
                      <span className="text-neutral-400 italic">Sin asignar</span>
                    )}
                  </p>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4">
                  <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">Logística asignada</p>
                  <p className="text-sm text-neutral-900 font-medium">
                    {solicitud.logistica_nombre ? (
                      <UsuarioNombreBoton usuarioId={solicitud.logistica_id} nombre={solicitud.logistica_nombre} />
                    ) : (
                      <span className="text-neutral-400 italic">Sin asignar</span>
                    )}
                  </p>
                </div>
                <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4">
                  <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-1">Transporte</p>
                  {solicitud.sin_traslado ? (
                    <p className="text-sm text-green-800">
                      No requiere: venta desde la sucursal (el vehículo ya estaba en el destino).
                    </p>
                  ) : solicitud.transportista ? (
                    <>
                      {solicitud.patente_camion && (
                        <p className="text-sm text-neutral-900 font-semibold font-mono">{formatearPatente(solicitud.patente_camion)}</p>
                      )}
                      {solicitud.conductor_nombre && <p className="text-sm text-neutral-900">{solicitud.conductor_nombre}</p>}
                      <p className="text-xs text-neutral-500">
                        {solicitud.transportista.nombre} · RUT {formatearRut(solicitud.transportista.rut)}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-neutral-400 italic">Se indica al despachar</p>
                  )}
                </div>
              </div>

              {/* Vehículo (uno por solicitud; las antiguas pueden tener más) */}
              <div className="space-y-3">
                <p className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">
                  {vehiculosLocal.length > 1 ? `Vehículos (${vehiculosLocal.length})` : 'Vehículo'}
                </p>
                {vehiculosLocal.length === 0 ? (
                  <p className="text-sm text-neutral-400 italic">Sin vehículo reservado.</p>
                ) : (
                  <div className="space-y-2">
                    {vehiculosLocal.map((v) => (
                      <div key={v.solicitud_vehiculo_id} className="flex items-center justify-between gap-3 bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-neutral-900 flex items-center justify-center shrink-0">
                            <Car className="w-4 h-4 text-white" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-neutral-900 font-mono">{v.patente}</p>
                            <p className="text-[11px] text-neutral-500 truncate">
                              {v.chasis} · {v.marca} {v.modelo}{v.anio ? ` · ${v.anio}` : ''}{v.color ? ` · ${v.color}` : ''}
                            </p>
                            {v.numero_guia && <p className="text-[11px] text-neutral-700 font-semibold">Guía: {v.numero_guia}</p>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {v.disponibilidad === 'reservado' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-neutral-900 text-white" title={DESCRIPCION_DISPONIBILIDAD.reservado}>{ETIQUETA_DISPONIBILIDAD.reservado}</span>
                          ) : v.disponibilidad === 'vendido' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-green-700 text-white" title={DESCRIPCION_DISPONIBILIDAD.vendido}>{ETIQUETA_DISPONIBILIDAD.vendido}</span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-white text-neutral-500 border border-neutral-300" title={DESCRIPCION_DISPONIBILIDAD.liberado}>{ETIQUETA_DISPONIBILIDAD.liberado}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {puedeCambiarVehiculo && (
                  <div className="flex items-center gap-2 pt-1">
                    <select
                      value={nuevoVehiculoId}
                      aria-label="Cambiar vehículo"
                      onChange={(e) => setNuevoVehiculoId(e.target.value)}
                      className="flex-1 px-3 py-2 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                    >
                      <option value="">Cambiar por otro vehículo...</option>
                      {vehiculosParaCambiar.map((v) => (
                        <option key={v.id} value={v.id}>{v.patente || v.chasis} — {v.marca} {v.modelo}{v.anio ? ` (${v.anio})` : ''}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleCambiarVehiculo}
                      disabled={!nuevoVehiculoId || isSubmitting}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-neutral-900 hover:bg-neutral-700 text-white text-sm font-semibold rounded-xl disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowLeftRight className="w-4 h-4" /> Cambiar
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* === HISTORIAL TAB === */}
          {detailTab === 'historial' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* Timeline */}
              <div className="lg:col-span-2">
                {cargando ? (
                  <p className="text-sm text-neutral-400 italic animate-pulse">Cargando historial…</p>
                ) : historial.length === 0 ? (
                  <p className="text-sm text-neutral-400 italic">Sin registros de auditoría.</p>
                ) : (
                  <div className="relative">
                    {historial.map((a, i, arr) => {
                      const tl = getTimelineInfo(a);
                      const desc = getTimelineDescription(a);
                      const isLast = i === arr.length - 1;
                      return (
                        <div key={a.id} className="flex gap-5 relative">
                          <div className="flex flex-col items-center shrink-0 w-5">
                            <div className={`w-4 h-4 rounded-full shrink-0 z-10 ${tl.dotClass}`} />
                            {!isLast && <div className="w-0.5 flex-1 bg-neutral-200 my-1" />}
                          </div>
                          <div className="pb-8 flex-1 min-w-0">
                            <div className="flex items-baseline gap-3 mb-0.5 flex-wrap">
                              <p className="text-xs text-neutral-400 font-medium whitespace-nowrap">{formatFecha(a.created_at)}</p>
                              <span className="text-xs text-neutral-300 hidden sm:inline">—</span>
                              <span className={`text-sm font-bold ${tl.textClass}`}>{tl.label}</span>
                            </div>
                            {a.usuario_id && (
                              <p className="text-sm text-neutral-700">
                                {a.accion === 'creacion' && <span className="text-neutral-500">Creada por </span>}
                                <UsuarioNombreBoton
                                  usuarioId={a.usuario_id}
                                  nombre={a.usuario_nombre}
                                  muted={false}
                                />
                                {getUserRoleFromSolicitud(a.usuario_id, solicitud) && (
                                  <span className="text-neutral-400"> ({getUserRoleFromSolicitud(a.usuario_id, solicitud)})</span>
                                )}
                              </p>
                            )}
                            {desc && <p className="text-sm text-neutral-500 mt-0.5">{desc}</p>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Side Panel */}
              <div className="space-y-5">
                {/* Info adicional card */}
                <div className="border border-neutral-200 rounded-xl p-5 space-y-4">
                  <h3 className="text-sm font-bold text-neutral-900">Información adicional</h3>
                  <div className="space-y-3">
                    <div>
                      <p className="text-[11px] text-neutral-400 font-medium">Tipo de traslado</p>
                      <p className="text-sm font-bold text-neutral-900">
                        {etiquetaTipoSolicitud(solicitud.tipo_solicitud)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-neutral-400 font-medium">Fecha estimada</p>
                      <p className="text-sm font-bold text-neutral-900">
                        {formatFecha(solicitud.fecha_tentativa_despacho) || '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-neutral-400 font-medium">{ETIQUETA_FECHA_LIMITE}</p>
                      <p className="text-sm font-bold text-neutral-900">
                        {formatFecha(solicitud.fecha_limite) || '—'}
                      </p>
                    </div>
                    {observaciones.length > 0 && (
                      <div>
                        <p className="text-[11px] text-neutral-400 font-medium">Observación</p>
                        <p className="text-sm font-bold text-neutral-900">
                          {observaciones[observaciones.length - 1].observacion}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Contacto de la solicitud */}
                <div className="border border-neutral-200 rounded-xl p-5 space-y-4">
                  <h3 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
                    <User className="w-4 h-4 text-neutral-500" />
                    Contacto de la solicitud
                  </h3>

                  {!responsableDetalle && getResponsableId(solicitud) && (
                    <p className="text-xs text-neutral-400 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Cargando contacto...
                    </p>
                  )}

                  {responsableDetalle || getResponsableNombre(solicitud) ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-neutral-200 flex items-center justify-center shrink-0">
                          <User className="w-6 h-6 text-neutral-500" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-neutral-900 break-words">
                            <UsuarioNombreBoton
                              usuarioId={getResponsableId(solicitud)}
                              nombre={responsableDetalle
                                ? `${responsableDetalle.nombre} ${responsableDetalle.apellido}`.trim()
                                : getResponsableNombre(solicitud)}
                            />
                          </p>
                          <p className="text-xs text-neutral-500">
                            {responsableDetalle
                              ? ROL_LABEL[responsableDetalle.rol]
                              : getResponsableRol(solicitud) || ''}
                          </p>
                        </div>
                      </div>
                      <div className="space-y-2 text-xs border-t border-neutral-100 pt-3">
                        <p className="flex items-center gap-2 text-neutral-600">
                          <Building2 className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span className="truncate">
                            {responsableDetalle?.sucursal_nombre || (responsableDetalle?.sucursal_id ? `#${responsableDetalle.sucursal_id}` : '—')}
                          </span>
                        </p>
                        <p className="flex items-center gap-2 text-neutral-600">
                          <Phone className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span className="truncate">{responsableDetalle?.telefono || '—'}</span>
                        </p>
                        <p className="flex items-center gap-2 text-neutral-600">
                          <Mail className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <span className="truncate">{responsableDetalle?.email || '—'}</span>
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-neutral-400 italic">Sin contacto asignado.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* === OBSERVACIONES TAB === */}
          {detailTab === 'obs' && (
            <div className="space-y-4">
              {observaciones.length > 0 ? (
                <div className="space-y-3">
                  {observaciones.map((obs) => (
                    <div key={obs.id} className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3">
                      <p className="text-sm text-neutral-900">{obs.observacion}</p>
                      <p className="text-xs text-neutral-400 mt-1.5">
                        <UsuarioNombreBoton
                          usuarioId={obs.usuario_id}
                          nombre={obs.usuario_nombre}
                          muted
                        />
                        {' · '}
                        {formatFecha(obs.created_at)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-neutral-400 italic py-4">Sin observaciones registradas.</p>
              )}
              {!abierta ? (
                <p className="text-xs text-neutral-500 pt-2">{soloLectura ? 'Puedes consultarla porque el vehículo sale de tu sucursal, pero no comentar ni adjuntar.' : MENSAJE_SOLICITUD_CERRADA}</p>
              ) : (
              <div className="flex items-center gap-2 pt-2">
                <input
                  type="text"
                  placeholder="Agregar observación..."
                  value={obsText}
                  onChange={(e) => setObsText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleAgregarObservacion(); }}
                  className="flex-1 px-4 py-2.5 bg-white border border-neutral-300 rounded-xl text-sm text-neutral-900 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900"
                />
                <button
                  type="button"
                  onClick={handleAgregarObservacion}
                  disabled={!obsText.trim() || isSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-neutral-900 hover:bg-neutral-700 text-white text-sm font-semibold rounded-xl disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Agregar
                </button>
              </div>
              )}
            </div>
          )}

          {/* === DOCUMENTOS TAB === */}
          {detailTab === 'docs' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-neutral-900">
                  {documentos.length === 0
                    ? 'Sin documentos adjuntos'
                    : `${documentos.length} documento${documentos.length === 1 ? '' : 's'}`}
                </p>
                <input
                  ref={fileDocRef}
                  type="file"
                  multiple
                  accept={ACEPTA_DOCUMENTOS}
                  className="hidden"
                  onChange={(e) => handleSubirDocs(e.target.files)}
                />
                {abierta && (
                <button
                  type="button"
                  onClick={() => fileDocRef.current?.click()}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-neutral-900 hover:bg-neutral-700 text-white text-sm font-semibold rounded-xl disabled:opacity-40 cursor-pointer"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                  Subir documentos
                </button>
                )}
              </div>
              {abierta && <p className="text-[11px] text-neutral-500">{TEXTO_FORMATOS_DOCUMENTO}</p>}

              {documentos.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="w-16 h-16 rounded-full bg-neutral-100 flex items-center justify-center mx-auto mb-4">
                    <FileText className="w-8 h-8 text-neutral-300" />
                  </div>
                  <p className="text-sm text-neutral-500 font-medium">Sin documentos adjuntos</p>
                  <p className="text-xs text-neutral-400 mt-1">Los documentos relacionados a esta solicitud aparecerán aquí.</p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {documentos.map((doc) => (
                    <li key={doc.id} className="flex items-center gap-3 p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
                      {esImagen(doc.tipo_mime) && vistas[doc.id] ? (
                        <button
                          type="button"
                          onClick={() => setImagenAmpliada(doc)}
                          title="Ver imagen"
                          className="w-12 h-12 rounded-lg overflow-hidden border border-neutral-200 bg-white shrink-0 cursor-zoom-in"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado de Storage, de vida corta */}
                          <img src={vistas[doc.id]} alt={doc.nombre_archivo} className="w-full h-full object-cover" loading="lazy" />
                        </button>
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5 text-neutral-500" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-neutral-900 truncate">{doc.nombre_archivo}</p>
                        <p className="text-xs text-neutral-500 truncate">
                          {formatTamano(doc.tamano_bytes)}
                          {doc.subido_por_nombre ? ` · ${doc.subido_por_nombre}` : ''}
                          {' · '}
                          {formatFecha(doc.created_at)}
                        </p>
                      </div>
                      {vistas[doc.id] && (
                        <button
                          type="button"
                          onClick={() =>
                            esImagen(doc.tipo_mime)
                              ? setImagenAmpliada(doc)
                              : window.open(vistas[doc.id], '_blank', 'noopener,noreferrer')
                          }
                          title="Ver"
                          className="p-2 text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDescargarDoc(doc)}
                        disabled={isSubmitting}
                        title="Descargar"
                        className="p-2 text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      {puedeEliminarDoc(doc) && (
                        <button
                          type="button"
                          onClick={() => handleEliminarDoc(doc)}
                          disabled={isSubmitting}
                          title="Eliminar"
                          className="p-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
      {imagenAmpliada && vistas[imagenAmpliada.id] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={imagenAmpliada.nombre_archivo}
          onClick={() => setImagenAmpliada(null)}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 p-4 bg-black/80"
        >
          <div className="flex items-center gap-2 max-w-full" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm text-white truncate">{imagenAmpliada.nombre_archivo}</p>
            <button
              type="button"
              onClick={() => handleDescargarDoc(imagenAmpliada)}
              className="p-2 rounded-lg text-white hover:bg-white/10 cursor-pointer"
              title="Descargar"
            >
              <Download className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setImagenAmpliada(null)}
              className="p-2 rounded-lg text-white hover:bg-white/10 cursor-pointer"
              title="Cerrar"
              aria-label="Cerrar"
            >
              <IconoCerrar className="w-4 h-4" />
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado de Storage, de vida corta */}
          <img
            src={vistas[imagenAmpliada.id]}
            alt={imagenAmpliada.nombre_archivo}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[80vh] object-contain rounded-lg"
          />
        </div>
      )}
      {dialogoConfirmacion}
    </div>
  );
}