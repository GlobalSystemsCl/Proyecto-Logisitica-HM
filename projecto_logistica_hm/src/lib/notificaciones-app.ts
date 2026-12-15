import {
  DESTINATARIOS_POR_EVENTO,
  rolesSegunEstado,
  type Destinatario,
  type DestinatarioConRol,
  type EventoNotificacion,
  type RolDestinatario,
} from '@/lib/notificaciones';

/**
 * Notificaciones dentro de la app (campana del encabezado) por cada cambio de
 * estado de una solicitud o traslado interno.
 *
 * Complementan a los correos (`lib/notificaciones.ts`): cubren todos los
 * cambios de estado y las observaciones, no solo los hitos con correo.
 *
 * Funciones puras: no tocan la BD, la red ni React.
 */

export type EventoApp = EventoNotificacion | 'solicitud_priorizada' | 'solicitud_asignada' | 'nueva_observacion';

/** Valores del enum `public.tipo_notificacion` que usa la app. */
export type TipoNotificacion =
  | 'NUEVA_SOLICITUD'
  | 'SOLICITUD_APROBADA'
  | 'SOLICITUD_RECHAZADA'
  | 'SOLICITUD_PRIORIZADA'
  | 'SOLICITUD_ASIGNADA'
  | 'SOLICITUD_CALENDARIZADA'
  | 'SOLICITUD_RECALENDARIZADA'
  | 'SOLICITUD_DESCALENDARIZADA'
  | 'SOLICITUD_EN_TRANSITO'
  | 'SOLICITUD_DESPACHO_REVERTIDO'
  | 'SOLICITUD_ENTREGADA'
  | 'SOLICITUD_FINALIZADA'
  | 'SOLICITUD_CANCELADA'
  | 'SOLICITUD_CANCELADA_TRANSITO'
  | 'SOLICITUD_INSISTENCIA'
  | 'NUEVA_OBSERVACION'
  | 'TRASLADO_INTERNO_CREADO'
  | 'TRASLADO_INTERNO_EN_TRANSITO'
  | 'TRASLADO_INTERNO_DESPACHO_REVERTIDO'
  | 'TRASLADO_INTERNO_RECEPCIONADO'
  | 'TRASLADO_INTERNO_CANCELADO'
  | 'NUEVO_USUARIO';

/**
 * Quién recibe la notificación en la app por cada evento (acordado el
 * 2026-10-14, completado el 2026-11-11). Siempre incluye a quienes reciben el
 * correo del mismo evento. En `solicitud_cancelada` y `solicitud_insistencia`
 * es el máximo posible: los reales dependen del estado (`rolesSegunEstado`).
 */
export const DESTINATARIOS_APP: Record<EventoApp, RolDestinatario[]> = {
  solicitud_creada: ['jefe_origen'],
  solicitud_aprobada: ['ejecutivo', 'logistica_zona'],
  solicitud_rechazada: ['ejecutivo'],
  solicitud_priorizada: ['ejecutivo'],
  solicitud_asignada: ['logistica_encargado', 'ejecutivo'],
  solicitud_calendarizada: ['ejecutivo', 'jefe_origen', 'jefe_recepcion', 'jefe_ubicacion'],
  solicitud_recalendarizada: ['ejecutivo', 'jefe_origen', 'jefe_recepcion', 'jefe_ubicacion'],
  solicitud_descalendarizada: ['ejecutivo', 'jefe_origen', 'jefe_recepcion', 'jefe_ubicacion'],
  solicitud_despachada: ['jefe_recepcion', 'ejecutivo', 'jefe_ubicacion'],
  solicitud_despacho_revertido: ['jefe_recepcion', 'ejecutivo', 'jefe_ubicacion'],
  solicitud_recepcionada: ['ejecutivo', 'logistica_encargado', 'jefe_origen'],
  // R1: venta sin traslado aprobada; Logística no participa.
  solicitud_lista_para_entregar: ['ejecutivo'],
  solicitud_finalizada: ['ejecutivo', 'jefe_origen', 'logistica_encargado'],
  solicitud_cancelada: [...DESTINATARIOS_POR_EVENTO.solicitud_cancelada],
  solicitud_cancelada_transito: ['ejecutivo', 'jefe_origen', 'jefe_recepcion', 'logistica_encargado'],
  solicitud_insistencia: [...DESTINATARIOS_POR_EVENTO.solicitud_insistencia],
  nueva_observacion: ['ejecutivo', 'jefe_origen', 'logistica_encargado'],
  traslado_interno_creado: ['jefe_recepcion', 'jefe_origen'],
  traslado_interno_despachado: ['jefe_recepcion', 'jefe_origen'],
  traslado_interno_despacho_revertido: ['jefe_recepcion', 'jefe_origen'],
  traslado_interno_recepcionado: ['logistica_encargado', 'jefe_origen'],
  traslado_interno_cancelado: ['jefe_origen', 'jefe_recepcion', 'logistica_encargado'],
};

export const TIPO_NOTIFICACION_POR_EVENTO: Record<EventoApp, TipoNotificacion> = {
  solicitud_creada: 'NUEVA_SOLICITUD',
  solicitud_aprobada: 'SOLICITUD_APROBADA',
  solicitud_rechazada: 'SOLICITUD_RECHAZADA',
  solicitud_priorizada: 'SOLICITUD_PRIORIZADA',
  solicitud_asignada: 'SOLICITUD_ASIGNADA',
  solicitud_calendarizada: 'SOLICITUD_CALENDARIZADA',
  solicitud_recalendarizada: 'SOLICITUD_RECALENDARIZADA',
  solicitud_descalendarizada: 'SOLICITUD_DESCALENDARIZADA',
  solicitud_despachada: 'SOLICITUD_EN_TRANSITO',
  solicitud_despacho_revertido: 'SOLICITUD_DESPACHO_REVERTIDO',
  solicitud_recepcionada: 'SOLICITUD_ENTREGADA',
  solicitud_lista_para_entregar: 'SOLICITUD_ENTREGADA',
  solicitud_finalizada: 'SOLICITUD_FINALIZADA',
  solicitud_cancelada: 'SOLICITUD_CANCELADA',
  solicitud_cancelada_transito: 'SOLICITUD_CANCELADA_TRANSITO',
  solicitud_insistencia: 'SOLICITUD_INSISTENCIA',
  nueva_observacion: 'NUEVA_OBSERVACION',
  traslado_interno_creado: 'TRASLADO_INTERNO_CREADO',
  traslado_interno_despachado: 'TRASLADO_INTERNO_EN_TRANSITO',
  traslado_interno_despacho_revertido: 'TRASLADO_INTERNO_DESPACHO_REVERTIDO',
  traslado_interno_recepcionado: 'TRASLADO_INTERNO_RECEPCIONADO',
  traslado_interno_cancelado: 'TRASLADO_INTERNO_CANCELADO',
};

/** El evento también tiene correo. */
export function esEventoConCorreo(evento: EventoApp): evento is EventoNotificacion {
  return Object.prototype.hasOwnProperty.call(DESTINATARIOS_POR_EVENTO, evento);
}

/** Roles que reciben la notificación en la app, con los datos del caso. */
export function rolesApp(
  evento: EventoApp,
  datos?: { estado?: string | null; estadoAnterior?: string | null }
): RolDestinatario[] {
  return rolesSegunEstado(evento, datos) ?? DESTINATARIOS_APP[evento];
}

/**
 * Une los destinatarios de cada rol sin repetir usuarios y sin incluir a quien
 * realizó la acción. A diferencia del correo, se deduplica por id.
 */
export function resolverDestinatariosApp(
  evento: EventoApp,
  porRol: Partial<Record<RolDestinatario, Destinatario[]>>,
  actorId: string | null,
  datos?: { estado?: string | null; estadoAnterior?: string | null }
): DestinatarioConRol[] {
  const vistos = new Set<string>();
  const resultado: DestinatarioConRol[] = [];
  for (const rol of rolesApp(evento, datos)) {
    for (const d of porRol[rol] ?? []) {
      if (!d.id || d.id === actorId || vistos.has(d.id)) continue;
      vistos.add(d.id);
      resultado.push({ ...d, rol });
    }
  }
  return resultado;
}

export interface DatosNotificacionApp {
  /** N° visible tal cual: `codigoSolicitud` (101-15) o `codigoTraslado` (#ABCD1234). */
  codigo: string;
  origen: string;
  destino: string;
  fechaProgramada?: string | null;
  fechaAnterior?: string | null;
  motivo?: string | null;
  conNovedades?: boolean;
  estadoAnterior?: string | null;
  esEvento?: boolean;
  /** Texto del usuario: mensaje de la insistencia o de la observación. */
  mensaje?: string | null;
}

export interface TextoNotificacion {
  titulo: string;
  mensaje: string;
}

/** Largo máximo del mensaje guardado (el motivo lo escribe un usuario). */
export const MAX_MENSAJE_NOTIFICACION = 300;

function recortar(texto: string, max: number): string {
  return texto.length <= max ? texto : `${texto.slice(0, max - 1).trimEnd()}…`;
}

export function textoNotificacion(evento: EventoApp, d: DatosNotificacionApp): TextoNotificacion {
  const ref = `${d.codigo} (${d.origen} → ${d.destino})`;
  const motivo = d.motivo?.trim() ? ` Motivo: ${d.motivo.trim()}` : '';
  const fecha = d.fechaProgramada ? ` para el ${d.fechaProgramada}` : '';
  const texto = d.mensaje?.trim() ? ` "${d.mensaje.trim()}"` : '';

  const textos: Record<EventoApp, TextoNotificacion> = {
    solicitud_creada: { titulo: 'Nueva solicitud por aprobar', mensaje: `La solicitud ${ref} espera tu aprobación.` },
    solicitud_aprobada: { titulo: 'Solicitud aprobada', mensaje: `La solicitud ${ref} fue aprobada.` },
    solicitud_rechazada: { titulo: 'Solicitud rechazada', mensaje: `La solicitud ${ref} fue rechazada.${motivo}` },
    solicitud_priorizada: { titulo: 'Solicitud en la cola', mensaje: `La solicitud ${ref} entró a la cola de prioridades.` },
    solicitud_asignada: { titulo: 'Logística asignada', mensaje: `La solicitud ${ref} ya tiene Logística asignada.` },
    solicitud_calendarizada: { titulo: 'Traslado programado', mensaje: `El traslado de la solicitud ${ref} quedó programado${fecha}.` },
    solicitud_recalendarizada: {
      titulo: 'Traslado reprogramado',
      mensaje: `El traslado de la solicitud ${ref} se reprogramó${fecha}${d.fechaAnterior ? ` (antes: ${d.fechaAnterior})` : ''}.${motivo}`,
    },
    solicitud_descalendarizada: { titulo: 'Programación quitada', mensaje: `La solicitud ${ref} volvió a la cola sin fecha de despacho.` },
    solicitud_despachada: { titulo: 'Vehículo en camino', mensaje: `La solicitud ${ref} fue despachada y va en tránsito.` },
    solicitud_despacho_revertido: { titulo: 'Despacho revertido', mensaje: `Se revirtió el despacho de la solicitud ${ref}: vuelve a estar programada.` },
    solicitud_recepcionada: {
      titulo: d.conNovedades ? 'Recibida con novedades' : 'Vehículo recibido',
      mensaje: `La solicitud ${ref} fue recibida en destino${d.conNovedades ? ' con novedades' : ''}.`,
    },
    solicitud_lista_para_entregar: {
      titulo: 'Lista para entregar',
      mensaje: `La solicitud ${ref} fue aprobada y el vehículo ya está en la sucursal: no requiere traslado. Puedes entregarlo al cliente.`,
    },
    solicitud_finalizada: d.esEvento
      ? { titulo: 'Vehículo de regreso', mensaje: `El vehículo de la solicitud ${ref} volvió del evento y quedó disponible.` }
      : { titulo: 'Entregada al cliente', mensaje: `La solicitud ${ref} se entregó al cliente.` },
    solicitud_cancelada: { titulo: 'Solicitud cancelada', mensaje: `La solicitud ${ref} fue cancelada.${motivo}` },
    solicitud_cancelada_transito: { titulo: 'Traslado cancelado en tránsito', mensaje: `El traslado de la solicitud ${ref} se canceló en tránsito.${motivo}` },
    solicitud_insistencia: { titulo: 'El ejecutivo insiste', mensaje: `El ejecutivo pide avanzar la solicitud ${ref}.${texto}` },
    nueva_observacion: { titulo: 'Nueva observación', mensaje: `Nueva observación en la solicitud ${ref}:${texto || ' (sin texto)'}` },
    traslado_interno_creado: { titulo: 'Nuevo traslado interno', mensaje: `Se creó el traslado interno ${ref}.` },
    traslado_interno_despachado: { titulo: 'Traslado interno en camino', mensaje: `El traslado interno ${ref} fue despachado y va en camino.` },
    traslado_interno_despacho_revertido: { titulo: 'Despacho revertido', mensaje: `Se revirtió el despacho del traslado interno ${ref}: vuelve a estar pendiente.` },
    traslado_interno_recepcionado: {
      titulo: d.conNovedades ? 'Traslado recibido con novedades' : 'Traslado interno recibido',
      mensaje: `El traslado interno ${ref} fue recibido en destino${d.conNovedades ? ' con novedades' : ''}.`,
    },
    traslado_interno_cancelado: {
      titulo: 'Traslado interno cancelado',
      mensaje: `El traslado interno ${ref} se canceló ${d.estadoAnterior === 'pendiente' ? 'antes de salir' : 'en tránsito'}.${motivo}`,
    },
  };

  const t = textos[evento];
  return { titulo: t.titulo, mensaje: recortar(t.mensaje, MAX_MENSAJE_NOTIFICACION) };
}

/**
 * Antigüedad legible de una notificación ("Hace 5 min", "Hace 2 h", "Hace 3 días").
 * Más de una semana: la fecha (dd-mm-aaaa). `ahora` se inyecta para los tests.
 */
export function tiempoRelativo(fechaIso: string, ahora: Date = new Date()): string {
  const fecha = new Date(fechaIso);
  if (Number.isNaN(fecha.getTime())) return '';
  const minutos = Math.floor((ahora.getTime() - fecha.getTime()) / 60_000);
  if (minutos < 1) return 'Ahora';
  if (minutos < 60) return `Hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `Hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias < 7) return dias === 1 ? 'Ayer' : `Hace ${dias} días`;
  return fecha.toLocaleDateString('es-CL', { timeZone: 'America/Santiago' });
}

/**
 * Usuario nuevo registrado (fase F): solo para los administradores, solo en la
 * campana y sin correo. No forma parte de `DESTINATARIOS_APP` porque no es un
 * evento de solicitud.
 */
export const TIPO_NUEVO_USUARIO: TipoNotificacion = 'NUEVO_USUARIO';
/** Abre Usuarios filtrado por el correo de la cuenta nueva, para revisar su rol. */
export function rutaNuevoUsuario(email: string): string {
  return `/admin/usuarios?q=${encodeURIComponent(email)}`;
}

export interface DatosNuevoUsuario {
  nombre: string;
  email: string;
  sucursal: string | null;
}

export function textoNotificacionNuevoUsuario(d: DatosNuevoUsuario): TextoNotificacion {
  const sucursal = d.sucursal ? ` en ${d.sucursal}` : '';
  return {
    titulo: 'Nuevo usuario registrado',
    mensaje: `${d.nombre} (${d.email}) se registró como Ejecutivo${sucursal}. Revisa si el rol y la sucursal corresponden.`,
  };
}

/**
 * R2 (2026-11-03): pantalla donde el destinatario hace la acción que le toca
 * después de cada evento. Quien solo se entera (sin acción) va al detalle en
 * Solicitudes. Cada pantalla abre el detalle con `?solicitud=`.
 *
 * Flujo: el jefe de local aprueba y prioriza (no se le avisa de lo que hace él
 * mismo); la solicitud priorizada aparece en el calendario de Logística, que la
 * programa. Por eso Logística va al calendario desde la aprobación. Una
 * insistencia lleva al Jefe a Aprobaciones (que abre el detalle aunque la
 * solicitud ya no esté pendiente) y a Logística al calendario.
 */
export const RUTA_ACCION: Partial<Record<EventoApp, Partial<Record<RolDestinatario, string>>>> = {
  solicitud_creada: { jefe_origen: '/solicitudes/aprobaciones' },
  solicitud_aprobada: { logistica_zona: '/logistica/calendarizaciones' },
  solicitud_asignada: { logistica_encargado: '/logistica/calendarizaciones' },
  solicitud_despachada: { jefe_recepcion: '/solicitudes/recepciones' },
  solicitud_insistencia: {
    jefe_origen: '/solicitudes/aprobaciones',
    logistica_encargado: '/logistica/calendarizaciones',
    logistica_zona: '/logistica/calendarizaciones',
  },
};

/** Enlace de la notificación para un destinatario según su papel en el evento. */
export function rutaAccion(
  evento: EventoApp,
  rol: RolDestinatario | null,
  entidad: 'solicitud' | 'traslado_interno',
  entidadId: string
): string {
  if (entidad === 'traslado_interno') return `/solicitudes/traslados?traslado=${encodeURIComponent(entidadId)}`;
  const base = (rol && RUTA_ACCION[evento]?.[rol]) || '/solicitudes';
  return `${base}?solicitud=${encodeURIComponent(entidadId)}`;
}

/** Enlace genérico (sin papel): detalle en Solicitudes o bandeja de traslados. */
export function rutaNotificacion(entidad: 'solicitud' | 'traslado_interno', entidadId: string): string {
  return rutaAccion('solicitud_creada', null, entidad, entidadId);
}
