import type { UserRole } from '@/types/auth.types';

/**
 * Catálogo único de las cards del dashboard. Es la **única** fuente de verdad
 * de qué ve cada rol: la UI no debe decidir módulos con condicionales sueltos.
 *
 * El `icono` es el nombre del icono de `lucide-react` (string, no componente)
 * para que el catálogo sea serializable y se pueda probar sin renderizar.
 *
 * Visibilidad: una card sin `soloAdmin` la ven el administrador y todos los
 * roles que tengan título propio en `tituloPorRol`.
 *
 * El `ejecutivo` **no tiene cards**: `/dashboard` lo redirige a `/solicitudes`,
 * que es su página principal y ya reúne todo lo que puede hacer (crear, editar,
 * seguir y entregar). Un hub con una sola destination sería redundante.
 */

export type DashboardCardGrupo = 'gestion' | 'operacion' | 'soporte';

export interface DashboardCard {
  /** Identificador estable, único en el catálogo. */
  clave: string;
  href: string;
  icono: string;
  grupo: DashboardCardGrupo;
  /** Orden explícito dentro del grupo. */
  orden: number;
  /** Nombre corto del módulo; se muestra como etiqueta sobre el título a los demás roles. */
  nombre: string;
  /** Nomenclatura de administración; la ve el `administrador`. */
  tituloAdmin: string;
  /**
   * Título del rol, redactado como una invitación a la acción en segunda
   * persona ("Revisa aquí…"). Su presencia también habilita la card.
   */
  tituloPorRol: Partial<Record<UserRole, string>>;
  descripcion: string;
  /** Acciones concretas que se pueden realizar en el módulo. */
  acciones: string[];
  soloAdmin?: boolean;
}

export const DASHBOARD_CARDS: DashboardCard[] = [
  {
    clave: 'sucursales',
    href: '/admin/sucursales',
    icono: 'Building2',
    grupo: 'gestion',
    orden: 5,
    nombre: 'Zonas y sucursales',
    tituloAdmin: 'Gestión de Zonas y Sucursales',
    tituloPorRol: {},
    descripcion:
      'Alta de zonas territoriales, agrupación de sucursales por zona y capacidades de estacionamiento por punto.',
    acciones: [
      'Crear y editar zonas territoriales',
      'Agrupar sucursales por zona',
      'Definir la capacidad de estacionamiento por sucursal',
      'Consultar las capacidades por sucursal',
    ],
    soloAdmin: true,
  },
  {
    clave: 'solicitudes',
    href: '/solicitudes',
    icono: 'FileText',
    grupo: 'gestion',
    orden: 10,
    nombre: 'Solicitudes',
    tituloAdmin: 'Gestión de Solicitudes',
    tituloPorRol: {
      jefe_local: 'Solicita aquí tu traslado y haz su seguimiento',
      logistica: 'Visualiza y rastrea tus solicitudes',
    },
    descripcion:
      'Módulo principal del flujo: aquí nacen y se siguen los traslados de vehículos entre sucursales.',
    acciones: [
      'Crear una solicitud de traslado o de evento',
      'Cambiar el vehículo de la solicitud antes de programarla',
      'Recibir y registrar la entrega al cliente final',
      'Ver el detalle, la trazabilidad y los documentos',
    ],
  },
  {
    clave: 'aprobaciones',
    href: '/solicitudes/aprobaciones',
    icono: 'CheckCircle2',
    grupo: 'gestion',
    orden: 20,
    nombre: 'Aprobaciones',
    tituloAdmin: 'Aprobaciones',
    tituloPorRol: {
      jefe_local: 'Revisa aquí tus solicitudes pendientes de aprobar',
    },
    descripcion:
      'Revisión de las solicitudes pendientes: se aprueba aceptando o ajustando la fecha límite de entrega propuesta, o se rechaza con un motivo.',
    acciones: [
      'Aprobar solicitudes confirmando la fecha límite de entrega propuesta',
      'Rechazar solicitudes indicando el motivo',
      'Consultar el estado y el motivo de rechazo de tus solicitudes',
    ],
  },
  {
    clave: 'recepciones',
    href: '/solicitudes/recepciones',
    icono: 'PackageCheck',
    grupo: 'gestion',
    orden: 25,
    nombre: 'Recepciones',
    tituloAdmin: 'Recepciones',
    tituloPorRol: {
      jefe_local: 'Revisa aquí tus vehículos en tránsito',
    },
    descripcion:
      'Vehículos en camino a tus sucursales: marca la llegada y registra si llegaron con novedades.',
    acciones: [
      'Recibir solicitudes y traslados internos en tránsito',
      'Registrar novedades y adjuntar fotos de la recepción',
    ],
  },
  {
    clave: 'prioridades',
    href: '/solicitudes/prioridades',
    icono: 'ListOrdered',
    grupo: 'gestion',
    orden: 30,
    nombre: 'Prioridades',
    tituloAdmin: 'Prioridades',
    tituloPorRol: {
      jefe_local: 'Ordena aquí la urgencia de tus solicitudes',
    },
    descripcion:
      'Cola de solicitudes ordenadas por urgencia. La posición 1 es lo más urgente de la sucursal.',
    acciones: [
      'Priorizar solicitudes arrastrándolas a la posición deseada',
      'Reordenar la cola de prioridad',
      'Sacar solicitudes de la cola',
    ],
  },
  {
    clave: 'traslados',
    href: '/solicitudes/traslados',
    icono: 'Truck',
    grupo: 'gestion',
    orden: 35,
    nombre: 'Traslados',
    tituloAdmin: 'Traslados',
    tituloPorRol: {
      jefe_local: 'Recibe aquí los traslados internos hacia tus sucursales',
      logistica: 'Gestiona aquí los traslados entre sucursales',
    },
    descripcion:
      'Traslados de vehículos ya vendidos entre sucursales, sin ocupar slots ni generar solicitudes.',
    acciones: [
      'Crear traslados con origen, destino y vehículos vendidos',
      'Despachar y confirmar el inicio del tránsito',
      'Recepcionar el traslado en la sucursal destino',
    ],
  },
  {
    clave: 'logistica',
    href: '/logistica/calendarizaciones',
    icono: 'CalendarDays',
    grupo: 'operacion',
    orden: 50,
    nombre: 'Calendarización',
    tituloAdmin: 'Gestión Logística',
    tituloPorRol: {
      jefe_local: 'Sigue aquí la programación de tus traslados',
      logistica: 'Programa y despacha aquí tus traslados',
    },
    descripcion:
      'Seguimiento visual del traslado: calendarización, despacho, tránsito y entrega en destino.',
    acciones: [
      'Programar el traslado con su fecha tentativa',
      'Despachar y confirmar el inicio del tránsito',
      'Recepcionar en destino y finalizar la entrega',
    ],
  },
  {
    clave: 'movimientos',
    href: '/logistica/movimientos',
    icono: 'FileText',
    grupo: 'operacion',
    orden: 52,
    nombre: 'Movimientos',
    tituloAdmin: 'Movimientos de traslados',
    tituloPorRol: {
      logistica: 'Revisa aquí los movimientos para validar la factura del transportista',
    },
    descripcion:
      'Todo lo despachado en un período (solicitudes y traslados internos), un vehículo por fila, con su transportista.',
    acciones: [
      'Elegir el período por fecha de despacho',
      'Filtrar por transportista, origen, destino, tipo, estado o chasis',
      'Ver cuántos vehículos movió cada transportista',
      'Medir por empresa, camión y tramo los tiempos de llegada y el porcentaje a tiempo',
      'Exportar a Excel lo filtrado',
    ],
  },
  {
    clave: 'transito',
    href: '/logistica/transito',
    icono: 'Truck',
    grupo: 'operacion',
    orden: 51,
    nombre: 'En tránsito',
    tituloAdmin: 'Vehículos en tránsito',
    tituloPorRol: {
      logistica: 'Revisa aquí lo que va en camino',
    },
    descripcion: 'Lo despachado que aún no se recepciona, con guía, camión, días en camino y atrasos.',
    acciones: [
      'Ver solicitudes y traslados internos en camino',
      'Buscar por chasis, guía, patente del camión o RUT',
      'Ver los atrasados y exportar a Excel',
    ],
  },
  {
    clave: 'transportistas',
    href: '/logistica/transportistas',
    icono: 'Truck',
    grupo: 'operacion',
    orden: 53,
    nombre: 'Transportistas',
    tituloAdmin: 'Empresas de transporte',
    tituloPorRol: {
      logistica: 'Administra aquí las empresas de transporte y sus camiones',
    },
    descripcion: 'Empresas de transporte con su RUT y sus camiones, con la patente y el transportista habitual, y las guías que han llevado.',
    acciones: [
      'Registrar una empresa con su RUT',
      'Buscar una guía por su número',
      'Agregar camiones con su patente y transportista',
      'Desactivar empresas o camiones que ya no se usan',
    ],
  },
  {
    clave: 'reportes',
    href: '/logistica/reportes',
    icono: 'BarChart3',
    grupo: 'operacion',
    orden: 55,
    nombre: 'Reportería',
    tituloAdmin: 'Reportería de Logística',
    tituloPorRol: {},
    descripcion:
      'Medición de cada usuario de Logística: tiempo de respuesta, pendientes, atrasos y entregas a tiempo.',
    acciones: [
      'Ver el tiempo de respuesta de cada usuario de Logística contra el plazo objetivo',
      'Detectar pendientes sin gestionar y solicitudes atrasadas',
      'Filtrar por período y exportar a Excel',
    ],
    soloAdmin: true,
  },
  {
    clave: 'vehiculos',
    href: '/admin/vehiculos',
    icono: 'CarFront',
    grupo: 'soporte',
    orden: 40,
    nombre: 'Vehículos',
    tituloAdmin: 'Gestión de Vehículos',
    tituloPorRol: {
      jefe_local: 'Consulta aquí el inventario de vehículos',
      logistica: 'Ubica y controla aquí los vehículos',
    },
    descripcion:
      'Alta de vehículos al inventario interno con sus datos completos y control de dónde están ubicados.',
    acciones: [
      'Cargar vehículos con chasis, patente, marca, modelo y año',
      'Editar el precio y los datos de un vehículo',
      'Consultar la disponibilidad y la sucursal de cada vehículo',
      'Filtrar el inventario por sucursal, estado y fecha de registro',
      'Ver qué vehículos van en camino y hacia qué sucursal',
    ],
  },
  {
    clave: 'slots',
    href: '/logistica/slots',
    icono: 'Grid2x2',
    grupo: 'soporte',
    orden: 41,
    nombre: 'Slots de estacionamiento',
    tituloAdmin: 'Slots de Estacionamiento',
    tituloPorRol: {
      jefe_local: 'Revisa aquí los espacios de tus sucursales',
      logistica: 'Revisa aquí los espacios de todas las sucursales',
    },
    descripcion:
      'Capacidad de estacionamiento de tus sucursales: slots ocupados, reservados y disponibles.',
    acciones: [
      'Revisar los slots libres de cada sucursal',
      'Detectar las sucursales sin disponibilidad',
    ],
  },
  {
    clave: 'usuarios',
    href: '/admin/usuarios',
    icono: 'Users',
    grupo: 'soporte',
    orden: 42,
    nombre: 'Usuarios',
    tituloAdmin: 'Gestión de Usuarios',
    tituloPorRol: {},
    descripcion:
      'Alta, edición y activación de cuentas del sistema, con envío de las credenciales por correo.',
    acciones: [
      'Crear usuarios y asignar su rol',
      'Editar datos, rol y sucursal',
      'Asignar zonas y sucursales a cargo',
      'Resetear la contraseña y activar o desactivar cuentas',
    ],
    soloAdmin: true,
  },
  {
    clave: 'ausencias',
    href: '/admin/ausencias',
    icono: 'CalendarClock',
    grupo: 'soporte',
    orden: 44,
    nombre: 'Ausencias',
    tituloAdmin: 'Ausencias de Logística',
    tituloPorRol: {},
    descripcion: 'Vacaciones o licencias de Logística: congela la cuenta y traspasa su trabajo y sus zonas a un sustituto.',
    acciones: [
      'Programar una ausencia con su sustituto',
      'Terminarla antes o cancelarla',
      'Al terminar, lo traspasado que siga abierto vuelve solo',
    ],
    soloAdmin: true,
  },
  {
    clave: 'historial',
    href: '/admin/historial',
    icono: 'History',
    grupo: 'soporte',
    orden: 43,
    nombre: 'Historial',
    tituloAdmin: 'Historial y Trazabilidad',
    tituloPorRol: {},
    descripcion:
      'Registro inmutable de cada acción del sistema: quién hizo qué, cuándo y sobre qué solicitud.',
    acciones: [
      'Consultar la auditoría con filtros',
      'Revisar las métricas operativas',
      'Exportar el historial a Excel',
    ],
    soloAdmin: true,
  },
];

/** Enlaces de soporte propios del usuario, presentes para todos los roles. */
export const LINKS_SOPORTE: Array<{ href: string; icono: string; titulo: string }> = [
  { href: '/perfil', icono: 'User', titulo: 'Mi perfil' },
  { href: '/faq', icono: 'CircleHelp', titulo: 'Preguntas frecuentes' },
];

/** Título visible de una card para el rol indicado. */
export function tituloDeCard(card: DashboardCard, rol: UserRole): string {
  return card.tituloPorRol[rol] ?? card.tituloAdmin;
}

/**
 * Etiqueta pequeña sobre el título. El administrador ve el título técnico, así
 * que lleva "Módulo"; el resto ve una frase de acción y la etiqueta le dice en
 * qué módulo entra.
 */
export function etiquetaDeCard(card: DashboardCard, rol: UserRole): string {
  return card.tituloPorRol[rol] !== undefined ? card.nombre : 'Módulo';
}

/** `true` si el rol debe ver la card en su dashboard. */
export function puedeVerCard(card: DashboardCard, rol: UserRole): boolean {
  if (card.soloAdmin) return rol === 'administrador';
  return rol === 'administrador' || card.tituloPorRol[rol] !== undefined;
}

/** Cards que ve un rol, en el orden de su campo `orden`. */
export function cardsPorRol(rol: UserRole): DashboardCard[] {
  return DASHBOARD_CARDS.filter((c) => puedeVerCard(c, rol)).sort((a, b) => a.orden - b.orden);
}

export interface DashboardSeccion {
  grupo: DashboardCardGrupo;
  titulo: string;
  descripcion: string;
  cards: DashboardCard[];
}

/** Metadatos de las secciones del dashboard, en orden de aparición. */
export const SECCIONES: Array<{ grupo: DashboardCardGrupo; titulo: string; descripcion: string }> = [
  {
    grupo: 'gestion',
    titulo: 'Gestión',
    descripcion: 'Módulos que requieren tu decisión y seguimiento',
  },
  {
    grupo: 'operacion',
    titulo: 'Operación',
    descripcion: 'Seguimiento visual de los traslados en curso',
  },
  {
    grupo: 'soporte',
    titulo: 'Soporte',
    descripcion: 'Administración del sistema y tu configuración',
  },
];

/** Secciones del dashboard de un rol, sin grupos vacíos. */
export function seccionesPorRol(rol: UserRole): DashboardSeccion[] {
  const cards = cardsPorRol(rol);
  return SECCIONES.map((s) => ({
    ...s,
    cards: cards.filter((c) => c.grupo === s.grupo),
  })).filter((s) => s.cards.length > 0);
}
