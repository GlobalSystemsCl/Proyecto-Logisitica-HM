<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Testing (obligatorio)

Vitest está configurado (`vitest.config.mts`, alias `@` → `src`).

**Regla: TODA función, método o helper nuevo debe venir acompañado de su test unitario en el mismo cambio.** Si la función toca la BD, el test se mockea `@/lib/supabase/admin` (o `@/lib/supabase/server`) y se ubica en `tests/unitarios/`. Si es pura, va sin mocks.

Comandos:
```bash
npm run test              # suite completa
npm run test:unit         # solo tests/unitarios
npm run test:coverage     # con reporte de coverage
npm run typecheck         # tsc --noEmit
npm run lint
```

Convenciones de test (ver `tests/plan_maestro_testing.md`):
- Nombre: `should_<resultado>_when_<condición>`
- Un `describe` por función/método, casos positivo, negativo y edge cases
- `vi.clearAllMocks()` en `beforeEach`
- Sin `test.only` / `test.skip`
- Funciones puras (`lib/fechas.ts`, parsers CSV, helpers de `types/`) NO se mockean
- Para fechas fijas usar `vi.setSystemTime(...)` + `vi.useRealTimers()` en `afterEach`

## Solicitudes en la UI

- El número visible de una solicitud es `<código de sucursal de origen>-<correlativo>` (101-15, 119B-3) y se arma solo con `codigoSolicitud` (`src/lib/codigoSolicitud.ts`), que necesita `sucursal`, `numero` y `codigo_sucursal` (incluirlo en todo select de solicitudes que muestre el número); los traslados internos usan `codigoTraslado(t)` ("T-15", `traslado_interno.numero`, lo asigna la BD): pasarle el traslado, no solo el id. No usar `id.slice(0, 8)` en código nuevo.
- El código visible de una sucursal es `sucursal.codigo` (texto: "101", o número + letra cuando comparten número: Lonquén 119A / acopio 119B, Torquemada 120A / acopio 120B; migración 20261118120000). En las demás coincide con `sucursal.id`. Para filtrar solicitudes por sucursal se usa `solicitud.sucursal` (el id). La BD asigna `solicitud.numero` y copia `solicitud.codigo_sucursal` (trigger `tr_asignar_numero_solicitud`): la app nunca los escribe. Al importar stock, la columna Ubicación se busca primero por código exacto.
- Tiempos de traslado (2026-12-15): se miden **por zona** (`sucursal.zona_id`), así que una sucursal nueva toma los tiempos de su zona. La fecha límite al crear y al aprobar no puede ser anterior a hoy + los días hábiles hasta el destino del vehículo más lejano (`fechaMinimaEntrega` / `errorFechaMinimaEntrega`, `lib/tiemposTraslado.ts`; el servidor valida con `SolicitudesService.errorPlazoDesdeOrigenes`). Misma zona: 2 días; los demás pares están en `DIAS_ENTRE_ZONAS` (valen en ambos sentidos); una zona nueva se agrega ahí. Sin zona no hay mínimo. No se cuentan feriados.
- Vehículo ocupado (punto 8, 2026-12-15): al tocar un vehículo "Ocupado" en Nueva solicitud se muestra `mensajeVehiculoOcupado` (`lib/vehiculoOcupado.ts`) con el número de la solicitud (`VehiculoInventario.solicitud_ocupante`) y los correos de los administradores activos (`SolicitudesService.getCorreosAdministradores`, columna `usuario.email`). Solo informa: no libera el vehículo.
- **Un vehículo por solicitud** (2026-12-15): `createSolicitud` recibe un solo `vehiculoId` y la BD rechaza el segundo (`tr_validar_un_vehiculo_por_solicitud`, migración 20261215120000). No se agregan ni quitan vehículos: se reemplaza con `SolicitudesService.cambiarVehiculo`. Las solicitudes antiguas pueden tener más, así que las listas siguen recorriendo `vehiculos`.
- "Hoy" siempre es `hoyISO()` (`lib/fechas.ts`), en hora de Chile: el servidor corre en UTC. No usar `getDate()` ni `toISOString().slice(0, 10)` para obtener el día actual.
- `ESTADOS_PRE_DESPACHO` (`lib/estadosSolicitud.ts`, incluye `asignada`): cuándo se puede cancelar una solicitud o cambiar su vehículo.
- Alcance de Logística (2026-12-15): ve las solicitudes que pide una sucursal de sus zonas **y** las que sacan el vehículo de una de ellas (`getSolicitudesFiltradas` y `puedeAccederSolicitud` deben coincidir). Solo una la programa: si está `asignada` a otra, primero se suelta. Los traslados internos siguen la misma idea (`TrasladoService.tieneZonaDelTraslado`: origen o destino).
- Consultar no es actuar (2026-12-15): las actions que solo leen una solicitud usan `requireSolicitudLectura`, que además deja entrar al jefe de local de la sucursal de salida del vehículo (`soloLectura`); las que escriben usan `requireSolicitudAccess`.
- Programar y quitar la fecha es de Logística (y el administrador), no del jefe de local. En pantalla el estado `calendarizada` se llama "Programada".
- Eventos (2026-12-15): el vehículo sigue reservado en `entregada` ("En el evento") y se libera con `registrarRegresoEvento` (función SQL `fn_registrar_regreso_evento`, migración 20261215130000), no con `finalizarSolicitud`. Lo registran el ejecutivo dueño, el jefe de local, Logística o el administrador. Nombres de estado con `etiquetaEstadoEvento` (`lib/textos.ts`).
- Plazo al programar: `diasDeTraslado` + `llegaTarde` (`lib/calendario.ts`) comparan la **llegada** estimada con la fecha límite, no el despacho. El semáforo de atraso es `semaforoFechaLimite` (`lib/atraso.ts`), por día: el mismo día del límite no está atrasada.
- Para que una solicitud se pueda abrir desde cualquier lista, envolver su número en `AbrirSolicitudDetalle` (`src/components/`).
- El transporte de una solicitud o de un traslado interno se define **al despachar**, no al programar ni al crear (2026-12-15): guía y empresa, obligatorias; patente y conductor, opcionales (`ModalDespacho`, `DatosDespacho`). Se guarda en `guia_despacho` (una fila vigente por solicitud o traslado; el número se puede repetir) con las funciones SQL `fn_despachar_solicitud` y `fn_despachar_traslado_interno`, que además copian los datos a `solicitud` / `traslado_interno` y a `numero_guia` del vehículo, de donde leen pantallas y reportes. `fn_revertir_despacho_solicitud` y `fn_revertir_despacho_traslado_interno` anulan la guía y limpian el transporte (la solicitud vuelve a `calendarizada`; el traslado, a `pendiente`). No pasar a `en_transito` por otro camino.
- Una venta cuyo vehículo ya está en la sucursal de destino es `sin_traslado` (`lib/ventaSucursal.ts`): al aprobarse queda `entregada`, sin Logística ni slots reservados.
- Slots: `sucursal.slots_ocupados` YA incluye los reservados (vehículos en la sucursal + reservas). Todo cálculo de uso, libres o estado pasa por `lib/slots.ts` (`usoSlots`, `enSucursal`, `slotsLibres`); nunca sumar `slots_ocupados + slots_reservados`.
- Para saber si un vehículo está libre (pedirlo o trasladarlo) se usa `ESTADOS_BLOQUEAN_VEHICULO` (reserva + `entregada`); `ESTADOS_ACTIVOS_RESERVA` es solo para los slots. También lo ocupa un traslado interno `pendiente` o `en_transito` (`ESTADOS_ACTIVOS_TRASLADO`): para pedirlo, validar con `SolicitudesService.errorVehiculoOcupado`. Ambas listas tienen su contraparte en SQL y un test que las compara.
- Solo se piden vehículos con sucursal de origen (`tieneUbicacion`, `lib/vehiculo.ts`): todo camino que reserve vehículos valida en el servidor con `SolicitudesService.validarVehiculosConUbicacion`. Los tipos de documento permitidos viven en `TIPOS_DOCUMENTO` (`lib/archivos.ts`) y deben coincidir con el bucket `solicitud-documentos`.
- Quién recibe correo y quién solo la campana está en `DESTINATARIOS_POR_EVENTO` (`lib/notificaciones.ts`) y `DESTINATARIOS_APP` (`lib/notificaciones-app.ts`); cancelación e insistencia dependen del estado (`rolesSegunEstado`). Correo solo si el destinatario debe actuar, si cambió un plan con el que contaba o si se cerró algo que inició. Todo correo pasa por `NotificacionService.enviar` (tope diario `CORREOS_TOPE_DIARIO`, anti-duplicado —solo si el último correo de esa solicitud o traslado fue el mismo aviso— y registro en `correo_envio`) y usa la plantilla de `lib/plantillaCorreo.ts`.
- El enlace de cada notificación sale de `rutaAccion` (`lib/notificaciones-app.ts`, tabla `RUTA_ACCION`) según el evento y el papel del destinatario. Una pantalla que sea destino de un aviso debe abrir el detalle con `?solicitud=` (o `?traslado=`): su propio modal si la solicitud está en la lista, o `AbrirSolicitudDesdeUrl` si no.

- Inventario: solo Logística y el administrador importan, registran, editan y mueven vehículos (`ROLES_GESTION_VEHICULOS` / `puedeGestionarVehiculos`, `lib/vehiculo.ts`); el jefe de local solo consulta. El rol Operaciones ya no existe (2026-11-17): no volver a agregarlo. La importación NO omite los chasis con "ELIMINAR": son vehículos válidos (decisión 2026-11-13).
- "Ubicación por Excel" (plantilla, lectura, reglas y textos) no se cambia: los usuarios ya están capacitados (2026-12-18). "Exportar" (`crearExportacionInventario`, `lib/plantillaUbicacion.ts`) genera el inventario completo en ese mismo formato con la ID Sucursal actual; al volver a subirlo, `separarFilasSinCambio` aparta antes del análisis las filas que no cambian (la plantilla nunca las trae). Sin tope de filas. El detalle por fila de "Importar Stock" está en `lib/detalleImportacion.ts`.
- Una sucursal sin zona no la ve ningún usuario de Logística: `/admin/sucursales` lo avisa con `resumenSinZona` (`lib/sucursalesSinZona.ts`).

- La ruta de una solicitud se muestra con `rutaSolicitud` / `origenVehiculo` (`lib/origenSolicitud.ts`): el origen es la sucursal desde la que sale el vehículo (`solicitud_vehiculo.sucursal_origen`), no `solicitud.sucursal` (la que pide). No armar `sucursal_nombre → destino` a mano.
- Confirmaciones y avisos: `useConfirmacion` (`components/Confirmacion.tsx`). No usar `window.confirm` ni `alert` (bloquean el navegador). Con un modal abierto, los errores van con `avisar`, encima del modal.

- Fechas en pantalla con `formatFecha` (dd/mm/aaaa) o `formatFechaLarga`; tipo de solicitud con `etiquetaTipoSolicitud` (`lib/textos.ts`). Un modal nuevo usa una capa `fixed inset-0` con fondo `bg-black/..` (o `aria-modal="true"`): así `AtraparFocoModales` (layout raíz) mantiene el foco dentro. Una fila que abre una solicitud usa `abrirDetalleDeFila` o `esClicEnControl` (`components/FilaAbreDetalle.tsx`).
- El rechazo guarda el motivo en `solicitud.motivo_cancelacion` además de la observación `[RECHAZO]`.

- Ver documentos en el navegador solo para `TIPOS_VISTA_PREVIA` (`lib/archivos.ts`: PNG, JPG, WEBP, PDF), con `getURLsVistaPrevia`. Descargar sigue forzando adjunto (`getURLDescarga`). Nunca abrir en línea HTML ni SVG.

- Fotos y documentos de traslados: `traslado_documento` (mismo bucket, prefijo `traslados/`), con `TrasladoService.subirDocumentos` y el acceso de `puedeAccederTraslado` (`lib/accesoTraslado.ts`).

## Transporte

- `public.transportista` es la **empresa** de transporte (nombre y RUT); sus camiones están en `camion`. Las patentes se guardan con `normalizarPatente` y se muestran con `formatearPatente` (`lib/patente.ts`). Empresas y camiones no se borran: se desactivan.
- Empresas y guías se relacionan **muchos a muchos** a través de `guia_despacho` (una fila por vehículo despachado): una empresa tiene muchas guías y un número puede estar en varias empresas. No hay tabla de guías aparte ni número único. Un vehículo viaja con **una sola** empresa y un solo camión a la vez (decisión 2026-12-16): una guía vigente por solicitud o traslado (índices únicos `guia_despacho_*_vigente_idx`). Se consultan con `TransportistaService.buscarGuias` (por número y/o empresa) y se agrupan con `agruparGuias` (`lib/guiaDespacho.ts`); las anuladas se muestran marcadas.
- Despachar (solicitudes y traslados internos) recibe `AsignacionTransporte` (empresa, patente y conductor) y el servidor la valida con `TransportistaService.resolverTransporte`: empresa activa y, si hay patente, camión activo de esa empresa. Toda pantalla que muestre el transporte debe funcionar sin patente ni conductor.
- El formulario de despacho usa `SelectorTransporteEmpresa`: empresa por nombre o RUT → camión de esa empresa → conductor (de `conductoresDeEmpresa` u otro escrito a mano).

## Cuentas

- Toda creación de cuentas valida el dominio con `validarDominioCorreo` (`src/lib/dominios.ts`, variable `DOMINIOS_CORREO_PERMITIDOS`). El login nunca se restringe por dominio.
- El registro crea la cuenta **activa** como ejecutivo (decisión del 2026-11-03): no volver a dejarla pendiente de aprobación. El administrador solo corrige rol o sucursal.
- Confirmación del correo (2026-12-03): el registro crea la cuenta **sin confirmar** y envía con Brevo un solo correo de bienvenida + enlace (`EmailService.enviarConfirmacionCuenta`, `lib/confirmacionCorreo.ts`). Sin confirmar no ingresa: `signIn` lo rechaza y reenvía otro enlace; el callback confirma el correo al verificar el enlace. Las cuentas que crea el administrador nacen confirmadas.
- El administrador solo recibe la notificación `NUEVO_USUARIO` (campana, sin correo); no agregarlo a los destinatarios del flujo de solicitudes.
- Los correos de Auth (recuperación de clave) se envían con Brevo usando `auth.admin.generateLink` y un enlace `token_hash` al callback. No usar `resetPasswordForEmail`: el SMTP por defecto de Supabase no entrega a los usuarios.
- Un usuario de Logística con solicitudes o traslados sin cerrar no pierde el rol ni se desactiva sin traspasarlos: `updateUser(..., { traspasarA })` (QA #25). Los estados que cuentan son los de `lib/ausencias.ts`.
- Ausencias de Logística (`AusenciaService`, `/admin/ausencias`): las zonas temporales del sustituto se guardan en `usuario_zona` con `ausencia_id`. Toda lectura de las zonas **propias** de un usuario filtra `.is('ausencia_id', null)`; el alcance de Logística (qué ve el sustituto) sí las incluye. Las rutas `/api/cron/*` se autorizan con `autorizadoCron` y quedan fuera del middleware.
- El middleware nunca cierra la sesión por un error al leer la cuenta, y cuando la cierra usa `signOut({ scope: 'local' })`.

## Ayuda

- Las preguntas frecuentes están en `src/config/faq.ts`, por rol y por vista. Si un cambio modifica lo que el usuario ve o una regla de negocio, actualizar ahí la respuesta que lo explica. Una ruta nueva se agrega a `RUTAS_VISTA` para que el botón de ayuda la reconozca.
