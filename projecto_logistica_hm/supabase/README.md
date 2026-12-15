# Base de datos — migraciones de la auditoría 2026-10-07

Hasta esta auditoría el esquema no estaba versionado (brecha 015). Esta carpeta
contiene las correcciones de base de datos de la auditoría como migraciones con
fecha, cada una con su script de reversión.

```
supabase/
├── scripts/00_respaldo_antes_de_migrar.sql   consultas de solo lectura para respaldar
├── scripts/04_limpiar_datos_prueba.sql       vacía los datos de prueba (una vez, no es migración)
├── migrations/                               cambios, en orden de aplicación
├── rollback/                                 reversión de cada migración (mismo nombre)
└── seed/                                     datos de prueba del ciclo de vida (ver seed/README.md)
```

## Orden de aplicación

> **Importante:** aplicar las migraciones **antes** de desplegar el código de la
> rama `fix/brechas-auditoria-2026-10-07`. El middleware nuevo lee
> `usuario.aprobado`; si la columna no existe, todas las sesiones se cierran.

| # | Archivo | Brechas | Riesgo |
|---|---|---|---|
| 0 | `scripts/00_respaldo_antes_de_migrar.sql` | — | Ninguno (solo lectura). Guardar los resultados |
| 1 | `20261007120000_brecha_001_005_permisos_escritura.sql` | 001, 005 | Bajo: la app escribe solo con service_role |
| 2 | `20261007120100_brecha_002_003_025_registro_y_aprobacion.sql` | 002, 003, 025 | Medio: reemplaza el trigger de alta de usuarios |
| 3 | `20261007120200_brecha_014_funciones_security_definer.sql` | 014 | Medio: fija search_path en todas las funciones |
| 4 | `20261007120300_brecha_010_bloqueo_doble_reserva.sql` | 010, 008 | Bajo: valida reservas en la BD |
| 5 | `20261007120400_brecha_016_fk_sucursal_restrict.sql` | 016 | Bajo |
| 6 | `20261007120500_brecha_024_indices_fk.sql` | 024 | Bajo: solo índices |
| 7 | `20261007120600_brecha_012_intentos_fallidos_atomico.sql` | 012, 010 | Bajo |

## Migraciones de los requisitos (rama `feature/requisitos-2026-10`)

Aplicar **antes** de desplegar el código de esa rama, en este orden:

| # | Archivo | Requisitos | Riesgo |
|---|---|---|---|
| 8 | `20261009110000_req_estado_traslado_cancelado.sql` | R8 | Bajo: agrega el valor `cancelado` al enum (va solo, fuera de transacción) |
| 9 | `20261009120000_req_traslados_cancelacion_recepcion.sql` | R8, R13, R14 | Bajo: columnas nuevas, trigger de 1 vehículo por traslado nuevo y funciones de cancelación |
| 10 | `20261009130000_req_indices_calendario_reportes.sql` | R16, R17 | Bajo: solo índices |
| 11 | `20261013120000_fix_cancelar_traslado_slots_ocupados.sql` | R8 | Bajo: reemplaza `fn_cancelar_traslado_interno` para que descuente también `slots_ocupados` del destino (las 8–10 ya están aplicadas en producción) |

## Brecha 011 — contadores de slots (aplicar en este orden)

| # | Archivo | Riesgo |
|---|---|---|
| 12 | `20261013130000_brecha_011_recalculo_slots_unificado.sql` | Bajo: `fn_recalcular_slots_sucursal` calcula ambos contadores (incluye traslados); `fn_recalcular_slots_ocupados` delega en ella |
| 13 | `20261013140000_brecha_011_triggers_recalculo.sql` | Medio: los triggers de reservas recalculan en vez de sumar/restar; triggers de borrado nuevos; elimina `trigger_disponibilidad` |
| 14 | `20261013150000_brecha_011_trigger_vehiculos.sql` | Medio: reactiva el recálculo por movimientos de vehículos con triggers por sentencia |
| 15 | `20261013160000_brecha_011_recalculo_global.sql` | Bajo: corrección única de datos; se puede repetir |

Marcha blanca: superar la capacidad solo emite un aviso (`RAISE NOTICE`); nunca bloquea.

## Asignaciones por rol

| # | Archivo | Riesgo |
|---|---|---|
| 16 | `20261013155000_asignacion_sucursales_y_zonas_por_rol.sql` | Medio: quita los encargados de sucursal que no son jefe de local (datos), agrega triggers de "un jefe por sucursal", una zona por usuario de Logística y amplía la RLS de lectura del jefe de local a todas sus sucursales. Después, ejecutar `scripts/03_asignar_sucursales_sin_jefe.sql` (deja Valparaíso, Santiago Centro y las sucursales de prueba a cargo de Joaquin Lepe). Ambos ya están aplicados en producción |

Se aplicó con la versión `20261013150000`, la misma de `brecha_011_trigger_vehiculos`. Como Supabase exige versiones únicas, se renombró a `20261013155000` (el contenido no cambió).

## Brecha 014 — puntos pendientes

| # | Archivo | Riesgo |
|---|---|---|
| 17 | `20261013170000_brecha_014_funciones_rol_y_sucursal.sql` | Medio: `es_administrador`, `tiene_rol` y `usuario_activo` solo cuentan `activo = true` (antes NULL contaba como activo); `usuario.activo` pasa a NOT NULL; `usuario_tiene_sucursal` no deja que un usuario con sesión consulte las sucursales de otro. Las policies sostienen casi todo el acceso: probar el login de cada rol después de aplicarla |

## Notificaciones en la app

| # | Archivo | Riesgo |
|---|---|---|
| 18 | `20261014120000_notificaciones_en_app.sql` | Bajo: agrega tipos al enum `tipo_notificacion`, índices de `notificacion`, publica la tabla en Realtime y elimina 3 funciones de trigger antiguas sin uso (`notificar_*`). Aplicada y registrada en el historial el 2026-10-14 |

## Quién inició la solicitud

| # | Archivo | Riesgo |
|---|---|---|
| 19 | `20261014130000_solicitud_creado_por.sql` | Bajo: agrega `solicitud.creado_por` y la completa desde la auditoría. **Aplicarla antes de desplegar el código**: la app la lee en todas las listas de solicitudes. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |

## Búsqueda de vehículos para traslados internos

| # | Archivo | Riesgo |
|---|---|---|
| 20 | `20261020120000_fn_vehiculos_disponibles_traslado.sql` | Bajo: crea la función `fn_vehiculos_disponibles_traslado` (solo `service_role`). Excluye reservados y vendidos en SQL, ordena por chasis y pagina. Mientras no esté aplicada, la app usa la consulta anterior, así que el orden de despliegue no importa. Ensayada en producción (revertida): 2.113 vehículos disponibles. Después de aplicarla, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |

## Transportista

| # | Archivo | Riesgo |
|---|---|---|
| 21 | `20261020130000_transportista.sql` | Bajo: tabla `transportista` (nombre, RUT único normalizado `12345678-9`, activo) y `transportista_id` en `solicitud` y `traslado_interno` (nulas, ON DELETE RESTRICT). **Aplicarla antes de desplegar el código**: las listas de solicitudes y traslados leen `transportista_id` y, sin la columna, quedan vacías. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 22 | `20261020140000_notificacion_nuevo_usuario.sql` | Bajo: agrega `NUEVO_USUARIO` al enum `tipo_notificacion` (notificación al administrador cuando alguien se registra). Sin transacción explícita. Si el código se despliega antes, el registro funciona igual y solo se pierde la notificación (el error queda en el log). Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 23 | `20261024120000_codigo_solicitud_por_sucursal.sql` | Medio: n° de solicitud `<código de sucursal de origen>-<correlativo>` (101-15). `sucursal.id` es el código del Excel de concesionarios: carga las 42 sucursales (101-145, sin slots ni zona) y deja igual las 4 de prueba (6-9). Agrega `sucursal.ultimo_numero_solicitud`, `solicitud.numero` (único por sucursal), numera las existentes por fecha de creación y crea el trigger `tr_asignar_numero_solicitud`. **Aplicarla antes de desplegar el código**: las listas leen `solicitud.numero` y, sin la columna, quedan vacías. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 24 | `20261027120000_recrear_vehiculo_formato_stock.sql` | Alto si se omite: la tabla `vehiculo` se borró con `DROP TABLE vehiculo CASCADE` el 2026-10-26 y sin ella el inventario, los traslados y las entregas fallan. Recrea la tabla con las columnas originales y las del Excel de stock (`tipo_vehiculo`, `marca_codigo`, `idv`; `anio` opcional), sus FK (`vehiculo_ubicacion_fkey` RESTRICT y las de `solicitud_vehiculo` y `traslado_interno_vehiculo`), los triggers de slots y la RLS. Requiere que las tablas de vínculo estén vacías (lo están tras `scripts/04_limpiar_datos_prueba.sql`). **Aplicarla antes de desplegar el código.** Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 25 | `20261103120000_documentos_excel_pdf_imagenes.sql` | Bajo: deja en `allowed_mime_types` del bucket `solicitud-documentos` solo PDF, PNG, JPEG, WEBP, Excel `.xlsx` y `.xls` (decisión del cliente, R11). Los archivos ya subidos no se tocan. Si el código se despliega antes, todo funciona salvo subir `.xls`. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 26 | `20261111120000_numero_guia_despacho.sql` | Bajo: agrega `numero_guia` (nula, no única, 1 a 40 caracteres) e índice en `solicitud_vehiculo` y `traslado_interno_vehiculo` (R15). **Aplicarla antes de desplegar el código**: las listas de solicitudes y traslados leen `numero_guia` y, sin la columna, quedan vacías. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 27 | `20261111130000_camion_transporte.sql` | Bajo: tabla `camion` (patente única normalizada, empresa, transportista habitual, activo) con RLS de solo lectura, y columnas nulas `patente_camion` y `conductor_nombre` en `solicitud` y `traslado_interno` (R10). `transportista` pasa a ser la empresa, sin cambios de columnas. Aplicarla antes de desplegar el código: la pantalla de transportistas lee `camion`. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 28 | `20261111140000_venta_sin_traslado.sql` | Bajo: `solicitud.sin_traslado` (default false) y `fn_recalcular_slots_sucursal` sin contar como reserva las ventas sin traslado (R1). **Aplicarla antes de desplegar el código**: las listas leen `sin_traslado`. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 29 | `20261112120000_logistica_varias_zonas.sql` | Bajo: elimina el índice único `usuario_zona_una_por_usuario` para que un usuario de Logística pueda tener varias zonas (R3). Se puede aplicar antes o después del código: con el código anterior simplemente no se ofrecen varias zonas. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 30 | `20261112130000_ausencias_logistica.sql` | Bajo: crea `ausencia_usuario` y `ausencia_traspaso` y agrega `usuario_zona.ausencia_id` (zonas temporales del sustituto, R9). Aplicar **antes** del código: la app filtra `usuario_zona` por `ausencia_id`. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 31 | `20261112140000_reserva_incluye_recepcionada.sql` | Bajo: deja en el repo `fn_validar_reserva_unica_vehiculo` con `entregada` (en producción ya estaba así, se había cambiado directo en la BD), agrega el trigger `tr_validar_vehiculo_trasladable` (la BD rechaza trasladar vehículos vendidos o reservados) y saca `entregada` de la búsqueda `fn_vehiculos_disponibles_traslado` (hallazgos QA #1 y #44). Se puede aplicar antes o después del código. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 32 | `20261112150000_notificaciones_completas.sql` | Bajo: agrega `SOLICITUD_INSISTENCIA`, `TRASLADO_INTERNO_CREADO`, `TRASLADO_INTERNO_EN_TRANSITO` y `TRASLADO_INTERNO_RECEPCIONADO` al enum `tipo_notificacion` (fuera de transacción) y crea `correo_envio` (registro de cada correo: topes diarios, anti-duplicado y auditoría; RLS sin policies, solo service_role). El orden de despliegue da igual: sin la tabla la app envía sin topes y sin los valores solo se pierden las notificaciones de campana de esos eventos. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 33 | `20261113100000_origen_vehiculo_solicitud.sql` | Bajo: agrega `solicitud_vehiculo.sucursal_origen` (sucursal desde la que sale el vehículo), un trigger que la llena al pedirlo y el relleno de las solicitudes no recepcionadas (hallazgo QA #38). **Aplicar antes de desplegar el código** (la app la lee en `SOLICITUD_SELECT`). Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 34 | `20261113110000_traslado_numero_documentos.sql` | Bajo: agrega `traslado_interno.numero` (secuencia; los existentes se numeran por fecha de creación) para mostrar los traslados como "T-15", y la tabla `traslado_documento` (RLS sin políticas) para las fotos al recibir un traslado (hallazgos QA #48 y #49). **Aplicar antes de desplegar el código** (la app lee `numero`). Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 35 | `20261118120000_codigo_sucursal_acopio.sql` | Medio: agrega `sucursal.codigo` (código visible, único; por defecto el id), deja Lonquén (119) y Torquemada (120) como **119A** y **120A**, crea sus acopios **119B** "LONQUEN ACOPIO-SANTIAGO" y **120B** "TORQUEMADA ACOPIO-VIÑA DEL MAR" (zona, dirección y slots de la madre, sin jefe; el id lo da la secuencia) y agrega `solicitud.codigo_sucursal`, que el trigger de numeración copia al crear (n° visible 119B-3). **Aplicarla antes de desplegar el código** (la app lee las columnas nuevas) y, si hay que limpiar, después de `scripts/05_limpiar_datos_prueba_2026-11.sql` (así el relleno de `codigo_sucursal` recorre pocas filas). Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 36 | `20261120120000_importacion_stock.sql` | Bajo: tabla `importacion_stock` (una fila por "Importar Stock"), columna `vehiculo.importacion_id` y `fn_revertir_importacion_stock`, que borra los vehículos de una importación que no se usan en solicitudes ni traslados. **Aplicarla antes de desplegar el código** (la importación escribe en la tabla nueva). Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 37 | `20261123120000_sucursal_activa.sql` | Bajo: columna `sucursal.activa` (por defecto true). Eliminar una sucursal con datos ahora la desactiva. **Aplicarla antes de desplegar el código** (desactivar escribe en la columna nueva). Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 38 | `20261215120000_un_vehiculo_por_solicitud.sql` | Bajo: trigger `tr_validar_un_vehiculo_por_solicitud` (cada solicitud nueva lleva un vehículo; no toca las antiguas), impide pedir o volver a trasladar un vehículo con un traslado interno activo, y permite cancelar traslados `pendiente`. Se puede aplicar antes o después del código; sin ella, cancelar un traslado pendiente da error. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 39 | `20261215130000_evento_ocupado_hasta_regreso.sql` | Bajo: el vehículo de un evento sigue reservado al recibirse y `fn_registrar_regreso_evento` lo libera en la sucursal indicada. Sin ella, "Registrar regreso" da error. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 40 | `20261216120000_guia_despacho.sql` | Medio: crea `guia_despacho` y las funciones que despachan y revierten el despacho; quita el camión a las solicitudes que aún no salen. Aplicarla **antes** de publicar el código: sin ella, "Despachar" y "Revertir despacho" dan error. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 41 | `20261216130000_guia_despacho_traslados.sql` | Bajo: `guia_despacho` admite traslados internos y `fn_despachar_traslado_interno` los despacha con su guía y camión. Aplicarla **antes** de publicar el código: sin ella, "Despachar" un traslado interno da error. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |
| 42 | `20261216140000_despacho_camion_opcional.sql` | Bajo: `guia_despacho` acepta patente y conductor vacíos, agrega `fn_revertir_despacho_traslado_interno` y su tipo de notificación. Aplicarla **antes** de publicar el código: sin ella, despachar sin patente o conductor y "Revertir despacho" de un traslado interno dan error. Después, volver a ejecutar `scripts/01_alinear_historial_migraciones.sql` |

## Historial de migraciones (brecha 015)

Las migraciones aplicadas desde el SQL Editor no quedan registradas en `supabase_migrations.schema_migrations`. **Ejecutado el 2026-10-14**, junto con `scripts/02_limpiar_sucursales_test.sql`: las 17 migraciones están aplicadas y registradas. `scripts/01_alinear_historial_migraciones.sql` registra los archivos de `migrations/` con su versión y nombre exactos. Un test (`tests/unitarios/script-historial-migraciones.test.ts`) falla si se agrega una migración sin registrarla en el script.

Desde ahí, aplicar todo cambio con la CLI (`supabase db push`) o actualizar el script en la misma tarea.

Después de aplicar la 9, ejecutar su "Verificación posterior". En particular,
tras la primera cancelación de una solicitud en tránsito, comprobar que los
slots reservados del destino bajaron.

## Cómo aplicarlas

Opción A — SQL Editor de Supabase (producción): pegar y ejecutar cada archivo
en el orden de la tabla. Cada migración está envuelta en `begin; … commit;`:
si algo falla, no queda aplicada a medias.

Opción B — Supabase CLI:

```bash
supabase link --project-ref yaqbccvlenouqmtqrlrq
supabase db push
```

Después de aplicar:

1. Ejecutar las consultas de "Verificación posterior" que trae cada archivo.
2. Revisar los advisors de seguridad y rendimiento en el dashboard.
3. Desplegar el código.
4. Prueba manual: login de cada rol, crear y aprobar una solicitud, registrar
   un usuario nuevo y aprobarlo, desactivar y reactivar un usuario.

## Reversión

Cada archivo de `rollback/` revierte la migración del mismo nombre. Algunos
requieren pegar la definición original obtenida con el script de respaldo
(se indica dentro del archivo). Revertir reabre la brecha correspondiente.

## Pendiente (brecha 015)

Generar la migración base del esquema completo con
`supabase db pull` (requiere la contraseña de la base y Docker) y, desde ahí,
hacer todo cambio de esquema como migración nueva.
