-- 015 · Semáforo de salud del Cerebro Seller (20-dic-2026)
--
-- Encargo de Juancho (20-dic, 19:35): «algo visual. Si está verde funciona,
-- amarillo algún fallo y en rojo el cerebro no funciona».
--
-- QUÉ RESPONDE. «¿Está trabajando el cerebro?». No juzga si sus decisiones son
-- buenas (eso lo mide amz_evaluar_decision); solo si las piezas que lo hacen
-- funcionar están vivas: los datos llegan, las tareas automáticas corren y las
-- pasadas del cerebro dejan señal.
--
-- EL PUNTO CIEGO QUE CIERRA. La pasada diaria termina en silencio cuando no hay
-- alarmas, así que un día tranquilo y un día en que no ha corrido se veían
-- igual. Desde hoy cada pasada deja un LATIDO (amz_latido) aunque no haga nada,
-- y el semáforo mira la edad del último latido.
--
-- SEÑALES (las que pueden poner rojo van marcadas con ●):
--   ● datos        · última descarga de Amazon (amz_ingestas)
--   ● automaticas  · trabajos de pg_cron amz-*: último resultado y si corren
--                    (uno recién creado que aún no ha corrido no cuenta como parado)
--   ● diaria       · latido de la pasada diaria (cada 24 h)
--   ● semanal      · latido del ciclo semanal (cada 7 días; primera, 21-dic)
--     anuncios     · gasto diario de anuncios descargado (amz_publicidad_dia)
--     investigador · latido o jugadas nuevas (días 1 y 15)
--     producto     · latido del cerebro de producto (día 5)
--     evaluaciones · decisiones con la ventana vencida sin nota
--     plazos       · decisiones tuyas con el plazo vencido sin procesar
--     pausa        · el cerebro está en pausa
-- Las no marcadas como mucho ponen amarillo: un retraso del investigador no
-- significa que el cerebro no funcione.
--
-- COLOR DE UNA PASADA (amz_salud_color, pura):
--   nunca ha corrido y aún no le toca (ahora < primera + 6 h) → gris (no cuenta)
--   nunca ha corrido, toca desde hace < 48 h                    → amarillo
--   nunca ha corrido, toca desde hace ≥ 48 h                    → rojo
--   edad ≤ frecuencia + 6 h                                     → verde
--   edad ≤ 2 × frecuencia + 6 h (se ha saltado una)             → amarillo
--   más                                                         → rojo
--   (si la señal no puede poner rojo, el rojo baja a amarillo)
-- COLOR GENERAL: rojo si alguna señal está en rojo; amarillo si alguna en
-- amarillo; si no, verde. El gris no cuenta.
--
-- AVISO. amz_cerebro_salud_vigilar() corre cada hora (pg_cron). Si el color
-- pasa a rojo, abre UNA fila 'alerta' en amz_recomendaciones (requiere_ok, para
-- que salga arriba en la vista Cerebro) y la publica en el Hub de Arestora;
-- cuando vuelve a verde o amarillo, la cierra como 'caducada' con la nota.
-- LÍMITE: la base de datos no puede mandar un push al móvil. El rojo se ve en
-- el Seller Hub y en el Hub de Arestora; el push solo llega si alguna tarea de
-- Claude está viva para mandarlo.

create table if not exists public.amz_latidos (
  id bigint generated always as identity primary key,
  tarea text not null check (tarea in ('diaria','semanal','producto','investigador')),
  cuando timestamptz not null default now(),
  estado text not null default 'ok' check (estado in ('ok','aviso','error')),
  nota text
);
create index if not exists amz_latidos_tarea_cuando on public.amz_latidos (tarea, cuando desc);
alter table public.amz_latidos enable row level security;
revoke all on public.amz_latidos from anon, authenticated;

-- Lo llama cada pasada del cerebro al terminar, haya hecho algo o no.
create or replace function public.amz_latido(p_tarea text, p_estado text default 'ok', p_nota text default null)
returns bigint language sql security definer set search_path = '' as $$
  insert into public.amz_latidos (tarea, estado, nota) values (p_tarea, coalesce(p_estado,'ok'), left(p_nota, 500))
  returning id;
$$;

-- Pura: color de una pasada periódica.
create or replace function public.amz_salud_color(p_ultima timestamptz, p_freq_h numeric, p_primera timestamptz,
                                                  p_ahora timestamptz, p_puede_rojo boolean default true)
returns text language sql immutable as $$
  select case when c = 'rojo' and not p_puede_rojo then 'amarillo' else c end
  from (select case
    when p_ultima is null and (p_primera is null or p_ahora < p_primera + interval '6 hours') then 'gris'
    when p_ultima is null and p_ahora < p_primera + interval '48 hours' then 'amarillo'
    when p_ultima is null then 'rojo'
    when p_ahora - p_ultima <= make_interval(hours => (p_freq_h + 6)::int) then 'verde'
    when p_ahora - p_ultima <= make_interval(hours => (2 * p_freq_h + 6)::int) then 'amarillo'
    else 'rojo' end c) x;
$$;

create or replace function public.amz_salud_edad(p_ultima timestamptz, p_ahora timestamptz)
returns text language sql immutable as $$
  select case when p_ultima is null then 'nunca'
    when p_ahora - p_ultima < interval '1 hour' then 'hace ' || greatest(1, extract(epoch from p_ahora - p_ultima)::int / 60) || ' min'
    when p_ahora - p_ultima < interval '48 hours' then 'hace ' || (extract(epoch from p_ahora - p_ultima)::int / 3600) || ' h'
    else 'hace ' || (extract(epoch from p_ahora - p_ultima)::int / 86400) || ' días' end;
$$;

create or replace function public.amz_cerebro_salud(p_ahora timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (p_ahora at time zone 'Europe/Madrid')::date;
  s jsonb := '[]'::jsonb;
  t timestamptz; t2 timestamptz; c text; n int; n2 int; txt text; e text; d date;
  -- Primeras pasadas previstas (hora de Madrid). Ver CEREBRO-SELLER.md §4 y §7.
  c_semanal  constant timestamptz := timestamptz '2026-12-21 09:37 Europe/Madrid';
  c_producto constant timestamptz := timestamptz '2027-01-05 10:13 Europe/Madrid';
  general text;
begin
  -- ● datos
  select max(cuando) into t from public.amz_ingestas where estado = 'ok';
  c := public.amz_salud_color(t, 24, timestamptz '2026-11-01', p_ahora, true);
  s := s || jsonb_build_object('clave','datos','nombre','Recibe los datos de Amazon','color',c,'critica',true,
        'texto', case c when 'verde' then 'Última descarga ' || public.amz_salud_edad(t, p_ahora) || '.'
                        else 'La última descarga correcta fue ' || public.amz_salud_edad(t, p_ahora) || '. Sin datos nuevos, el cerebro decide a ciegas.' end);

  -- ● automaticas (pg_cron)
  select count(*) filter (where d.status = 'failed' and d.start_time > p_ahora - interval '26 hours'),
         count(*) filter (where d.start_time < p_ahora - interval '30 hours'),
         string_agg(j.jobname, ', ') filter (where d.status = 'failed' and d.start_time > p_ahora - interval '26 hours'),
         string_agg(j.jobname, ', ') filter (where d.start_time < p_ahora - interval '30 hours')
    into n, n2, txt, e
    from cron.job j
    left join lateral (select r.status, r.start_time from cron.job_run_details r where r.jobid = j.jobid
                       order by r.start_time desc limit 1) d on true
   where j.active and j.jobname like 'amz-%';
  c := case when n2 >= 2 then 'rojo' when n2 = 1 or n > 0 then 'amarillo' else 'verde' end;
  s := s || jsonb_build_object('clave','automaticas','nombre','Tareas automáticas de la base de datos','color',c,'critica',true,
        'texto', case c when 'verde' then 'Todas han corrido bien en las últimas 24 h.'
                 else concat_ws(' ', case when n > 0 then 'Han fallado: ' || txt || '.' end,
                                     case when n2 > 0 then 'Llevan más de 30 h sin correr: ' || e || '.' end) end);

  -- ● diaria: latido; mientras no haya ninguno, vale una fila del operativo (antes del 015).
  select max(cuando) into t from public.amz_latidos where tarea = 'diaria';
  if t is null then select max(creada) into t from public.amz_recomendaciones where cerebro = 'operativo'; end if;
  c := public.amz_salud_color(t, 24, timestamptz '2026-12-20 08:00 Europe/Madrid', p_ahora, true);
  select estado, nota into e, txt from public.amz_latidos where tarea = 'diaria' order by cuando desc limit 1;
  if c = 'verde' and e = 'error' then c := 'amarillo'; end if;
  s := s || jsonb_build_object('clave','diaria','nombre','Pasada diaria del cerebro','color',c,'critica',true,
        'texto', case when c = 'verde' then 'Ha pasado ' || public.amz_salud_edad(t, p_ahora) || (case when e = 'aviso' then '. Dejó un aviso: ' || coalesce(txt,'') else '.' end)
                      when e = 'error' and c = 'amarillo' then 'Corrió ' || public.amz_salud_edad(t, p_ahora) || ' pero terminó con error: ' || coalesce(txt,'sin detalle') || '.'
                      else 'No da señales desde ' || public.amz_salud_edad(t, p_ahora) || '. Tendría que pasar cada día.' end);

  -- ● semanal
  select max(cuando) into t from public.amz_latidos where tarea = 'semanal';
  select max(creada) into t2 from public.amz_recomendaciones where modulo = 'cerebro_semana';
  t := greatest(t, t2);
  c := public.amz_salud_color(t, 168, c_semanal, p_ahora, true);
  s := s || jsonb_build_object('clave','semanal','nombre','Ciclo semanal (lunes)','color',c,'critica',true,
        'texto', case c when 'gris' then 'Su primera pasada es el lunes 21 de diciembre a las 09:37.'
                        when 'verde' then 'Última pasada ' || public.amz_salud_edad(t, p_ahora) || '.'
                        else case when t is null then 'Tenía que haber pasado el lunes 21 y no hay rastro.'
                                  else 'No pasa desde ' || public.amz_salud_edad(t, p_ahora) || '. Tendría que pasar cada lunes.' end end);

  -- anuncios
  select max(dia) into d from public.amz_publicidad_dia;
  c := case when d >= v_hoy - 2 then 'verde' else 'amarillo' end;
  s := s || jsonb_build_object('clave','anuncios','nombre','Gasto diario de anuncios','color',c,'critica',false,
        'texto', case c when 'verde' then 'Descargado hasta el ' || to_char(d, 'DD-MM') || '.'
                        else 'El último día descargado es el ' || coalesce(to_char(d, 'DD-MM'), 'ninguno') || ': el cerebro no ve lo que gastan los anuncios.' end);

  -- investigador (días 1 y 15)
  select max(cuando) into t from public.amz_latidos where tarea = 'investigador';
  select max(actualizado::timestamptz) into t2 from public.amz_playbook;
  t := greatest(t, t2);
  c := public.amz_salud_color(t, 16 * 24, timestamptz '2026-12-19', p_ahora, false);
  s := s || jsonb_build_object('clave','investigador','nombre','Investigador (días 1 y 15)','color',c,'critica',false,
        'texto', case c when 'verde' then 'Última pasada ' || public.amz_salud_edad(t, p_ahora) || '.'
                        else 'Sin novedades desde ' || public.amz_salud_edad(t, p_ahora) || '.' end);

  -- producto (día 5)
  select max(cuando) into t from public.amz_latidos where tarea = 'producto';
  select max(creada) into t2 from public.amz_recomendaciones where cerebro = 'producto';
  t := greatest(t, t2);
  c := public.amz_salud_color(t, 32 * 24, c_producto, p_ahora, false);
  s := s || jsonb_build_object('clave','producto','nombre','Cerebro de producto (día 5)','color',c,'critica',false,
        'texto', case c when 'verde' then 'Última pasada ' || public.amz_salud_edad(t, p_ahora) || '.'
                        when 'gris' then 'Su primera pasada mensual es el 5 de enero.'
                        else 'Sin pasar desde ' || public.amz_salud_edad(t, p_ahora) || '. Tendría que pasar el día 5 de cada mes.' end);

  -- evaluaciones atrasadas (la nota la pone pg_cron cada mañana; 3 días de margen)
  select count(*) into n from public.amz_recomendaciones
   where metrica is not null and evaluada_en is null and ventana_hasta < v_hoy - 3
     and estado in ('ejecutada','aprobada','decidida');
  s := s || jsonb_build_object('clave','evaluaciones','nombre','Comprueba si sus decisiones salieron bien','color',
        case when n = 0 then 'verde' else 'amarillo' end,'critica',false,
        'texto', case when n = 0 then 'Al día.' else n || ' decisiones llevan más de 3 días con la fecha de comprobación vencida y sin nota.' end);

  -- plazos vencidos sin procesar
  select count(*) into n from public.amz_recomendaciones
   where requiere_ok and estado in ('propuesta','decidida') and plazo < v_hoy - 1;
  s := s || jsonb_build_object('clave','plazos','nombre','Aplica lo que pasa si no respondes','color',
        case when n = 0 then 'verde' else 'amarillo' end,'critica',false,
        'texto', case when n = 0 then 'Al día.' else n || ' decisiones tuyas tienen el plazo vencido y el cerebro no ha aplicado la opción por defecto.' end);

  -- pausa
  if coalesce((select valor from public.amz_config where clave = 'cerebro_pausa'), 'false') = 'true' then
    s := s || jsonb_build_object('clave','pausa','nombre','En pausa','color','amarillo','critica',false,
          'texto','Lo has pausado tú: sigue mirando, pero no cambia nada.');
  end if;

  general := case when exists (select 1 from jsonb_array_elements(s) x where x->>'color' = 'rojo') then 'rojo'
                  when exists (select 1 from jsonb_array_elements(s) x where x->>'color' = 'amarillo') then 'amarillo'
                  else 'verde' end;
  return jsonb_build_object('color', general, 'calculado', p_ahora,
    'resumen', case general when 'verde' then 'El cerebro funciona.'
                            when 'amarillo' then 'El cerebro funciona, pero algo falla.'
                            else 'El cerebro no funciona.' end,
    'senales', s);
end $$;

-- Para la vista Cerebro del Hub (solo el titular).
create or replace function public.amz_panel_salud()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.amz_exigir_titular();
  return public.amz_cerebro_salud(now());
end $$;

-- Vigilante (pg_cron, cada hora): abre o cierra la alerta roja.
create or replace function public.amz_cerebro_salud_vigilar()
returns text language plpgsql security definer set search_path = '' as $$
declare v jsonb := public.amz_cerebro_salud(now()); v_id bigint; v_motivo text;
begin
  select id into v_id from public.amz_recomendaciones
   where modulo = 'cerebro_salud' and estado = 'alerta' order by id desc limit 1;
  if v->>'color' = 'rojo' then
    select string_agg((x->>'nombre') || ': ' || (x->>'texto'), ' · ') into v_motivo
      from jsonb_array_elements(v->'senales') x where x->>'color' = 'rojo';
    if v_id is null then
      insert into public.amz_recomendaciones (modulo, cerebro, pais, accion, motivo, confianza, estado, explicacion, requiere_ok, datos)
      values ('cerebro_salud', 'operativo', 'ES', 'El cerebro no funciona', v_motivo, 'alta', 'alerta',
              'Semáforo en ROJO: el cerebro no está trabajando. ' || v_motivo ||
              ' Mientras siga así, nadie vigila stock, anuncios ni precios. Abre una conversación en el proyecto del Seller y di «el semáforo del cerebro está en rojo».',
              true, v);
    else
      update public.amz_recomendaciones set motivo = v_motivo, datos = v where id = v_id;
    end if;
  elsif v_id is not null then
    update public.amz_recomendaciones
       set estado = 'caducada', decidido_en = now(),
           nota_decision = 'Resuelto solo: el semáforo volvió a ' || (v->>'color') || ' el ' || to_char(now() at time zone 'Europe/Madrid', 'DD-MM HH24:MI') || '.'
     where id = v_id;
  end if;
  return v->>'color';
end $$;

-- Hub de Arestora: si está en rojo, el aviso sale el primero de la lista.
create or replace function public.amz_hub_avisos()
returns jsonb language sql stable security definer set search_path = 'public' as $$
  with salud as (select public.amz_cerebro_salud(now()) v)
  select jsonb_build_object(
    'generado', now(),
    'total', (select count(*) from public.amz_recomendaciones where estado = 'propuesta')
             + case when (select v->>'color' from salud) = 'rojo' then 1 else 0 end,
    'pendientes',
      case when (select v->>'color' from salud) = 'rojo'
           then jsonb_build_array(jsonb_build_object(
                  'texto', 'ROJO · El cerebro del Seller no funciona. Mira el semáforo en la vista Cerebro.',
                  'enlace', 'https://aresstore-seller-hub.vercel.app/#gestion/cerebro'))
           else '[]'::jsonb end
      || coalesce((
      select jsonb_agg(jsonb_build_object(
               'texto', '#' || r.id || ' · ' || coalesce(r.pais || ' · ', '')
                        || left(r.accion, 180) || case when length(r.accion) > 180 then '…' else '' end,
               'enlace', 'https://aresstore-seller-hub.vercel.app/#gestion/vivo')
             order by r.creada)
        from (select id, pais, accion, creada
                from public.amz_recomendaciones
               where estado = 'propuesta'
               order by creada
               limit 30) r), '[]'::jsonb));
$$;

revoke all on function public.amz_latido(text, text, text) from public, anon, authenticated;
grant execute on function public.amz_latido(text, text, text) to service_role;
revoke all on function public.amz_cerebro_salud(timestamptz) from public, anon, authenticated;
grant execute on function public.amz_cerebro_salud(timestamptz) to service_role;
revoke all on function public.amz_cerebro_salud_vigilar() from public, anon, authenticated;
grant execute on function public.amz_cerebro_salud_vigilar() to service_role;
revoke all on function public.amz_panel_salud() from public, anon;
grant execute on function public.amz_panel_salud() to authenticated, service_role;

select cron.schedule('amz-cerebro-salud', '41 * * * *', 'select public.amz_cerebro_salud_vigilar()');
