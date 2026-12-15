-- =============================================================================
-- Datos de prueba: 3 solicitudes en tránsito hacia la sucursal 109
-- =============================================================================
-- Cada una lleva un vehículo libre de otra sucursal, para que el jefe de local
-- de la 109 las reciba en Recepciones. Todo o nada: si faltan vehículos libres,
-- no crea ninguna. Cada ejecución crea 3 más.
-- =============================================================================
do $$
declare
  v_destino    constant bigint := 109;
  v_jefe       constant uuid := '13e88c4d-3bd6-431e-94ce-b3eea73a3d25';
  v_hoy        constant date := (now() at time zone 'America/Santiago')::date;
  v_logistica  uuid;
  v_ejecutivo  uuid;
  v_camion     record;
  v_vehiculo   record;
  v_solicitud  uuid;
  v_creadas    int := 0;
begin
  select u.id into v_logistica from public.usuario u where u.rol = 'logistica' and u.activo order by u.id limit 1;
  select u.id into v_ejecutivo from public.usuario u
  where u.rol = 'ejecutivo' and u.activo and u.sucursal_id = v_destino order by u.id limit 1;
  select c.patente, c.transportista_id, c.conductor_nombre into v_camion
  from public.camion c where c.activo order by c.patente limit 1;
  if v_logistica is null or v_camion.patente is null then
    raise exception 'Falta un usuario de Logística o un camión activo.';
  end if;

  for v_vehiculo in
    select v.id
    from public.vehiculo v
    where v.ubicacion is not null
      and v.ubicacion <> v_destino
      and not exists (
        select 1 from public.solicitud_vehiculo sv
        where sv.vehiculo_id = v.id and sv.disponibilidad in ('reservado', 'vendido')
      )
      and not exists (
        select 1 from public.traslado_interno_vehiculo tv
        join public.traslado_interno t on t.id = tv.traslado_id
        where tv.vehiculo_id = v.id and t.estado in ('pendiente', 'en_transito')
      )
    order by v.chasis
    limit 3
  loop
    insert into public.solicitud (
      sucursal, sucursal_destino, tipo_solicitud, estado, ejecutivo_id, jefe_local_id, logistica_id, creado_por,
      fecha_confirmacion, fecha_tentativa_despacho, fecha_despacho, fecha_inicio_transito, fecha_limite,
      transportista_id, patente_camion, conductor_nombre
    ) values (
      v_destino, v_destino, 'venta', 'en_transito', coalesce(v_ejecutivo, v_jefe), v_jefe, v_logistica, v_jefe,
      now(), v_hoy::timestamp at time zone 'UTC', now(), now(), (v_hoy + 14)::timestamp at time zone 'UTC',
      v_camion.transportista_id, v_camion.patente, v_camion.conductor_nombre
    ) returning id into v_solicitud;

    v_creadas := v_creadas + 1;
    insert into public.solicitud_vehiculo (solicitud_id, vehiculo_id, disponibilidad, numero_guia)
    values (v_solicitud, v_vehiculo.id, 'reservado', 'PRUEBA-' || v_creadas);
  end loop;

  if v_creadas < 3 then
    raise exception 'Solo hay % vehículos libres fuera de la %: no se creó ninguna solicitud.', v_creadas, v_destino;
  end if;
end $$;

-- Las 3 últimas solicitudes en tránsito hacia la 109.
select s.sucursal || '-' || s.numero as solicitud, v.chasis, v.marca, v.modelo, o.nombre as sale_de, sv.numero_guia
from public.solicitud s
join public.solicitud_vehiculo sv on sv.solicitud_id = s.id
join public.vehiculo v on v.id = sv.vehiculo_id
left join public.sucursal o on o.id = sv.sucursal_origen
where s.sucursal_destino = 109 and s.estado = 'en_transito'
order by s.numero desc
limit 3;
