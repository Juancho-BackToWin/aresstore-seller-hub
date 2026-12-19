-- 011 · Cerebro Seller en el Hub (19-dic-2026)
--
-- Juancho, 19-dic 21:57: «todo lo que salga debe aparecer en mi Hub del Seller…
-- sin yo dar el OK a todo, solo a lo imprescindible. Decisiones que sabes tú más
-- que yo, tómalas tú y simplemente informa, con términos que yo entienda».
--
-- Qué añade:
--   · amz_recomendaciones.explicacion  → qué se ha hecho o se propone, en lenguaje llano.
--   · amz_recomendaciones.requiere_ok  → true solo en lo reservado a Juancho
--                                        (CEREBRO-SELLER.md §6).
--   · amz_panel_cerebro()              → todo lo del cerebro para la vista «Cerebro».
--   · amz_panel_decidir(id, decision, nota) → Juancho aprueba o rechaza desde el Hub.
-- Las tablas siguen cerradas; las funciones exigen la sesión del titular.

alter table public.amz_recomendaciones
  add column if not exists explicacion text,
  add column if not exists requiere_ok boolean not null default false;

create index if not exists amz_recomendaciones_ok_idx
  on public.amz_recomendaciones (requiere_ok) where requiere_ok;

create or replace function public.amz_panel_cerebro()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.amz_exigir_titular();
  return jsonb_build_object(
    'esperan', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select id, creada, cerebro, modulo, sku, accion, explicacion, motivo,
               impacto_eur_mes, confianza, estado, datos
        from public.amz_recomendaciones
        where requiere_ok and estado in ('propuesta', 'decidida', 'alerta')
        order by id desc limit 50) r), '[]'::jsonb),
    'hecho', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select id, creada, cerebro, modulo, sku, accion, explicacion, estado,
               metrica, valor_antes, ventana_hasta, resultado, puntuacion, evaluada_en,
               impacto_eur_mes, confianza
        from public.amz_recomendaciones
        where cerebro is not null and not requiere_ok
        order by id desc limit 80) r), '[]'::jsonb),
    'progreso', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.mes desc) from public.amz_cerebro_progreso p), '[]'::jsonb),
    'aprendizajes', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.id desc) from (
        select id, creado, cerebro, area, aprendizaje, evidencia, aplica_a, veces_confirmado
        from public.amz_aprendizajes where vigente order by id desc limit 40) a), '[]'::jsonb),
    'jugadas', coalesce((
      select jsonb_object_agg(validacion, n) from (
        select validacion, count(*) n from public.amz_playbook where vigente group by validacion) j), '{}'::jsonb)
  );
end;
$$;

create or replace function public.amz_panel_decidir(p_id bigint, p_decision text, p_nota text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  fila public.amz_recomendaciones%rowtype;
begin
  perform public.amz_exigir_titular();
  if p_decision not in ('aprobada', 'rechazada') then
    raise exception 'Decisión no válida: %', p_decision;
  end if;
  select * into fila from public.amz_recomendaciones where id = p_id for update;
  if not found then raise exception 'No existe la fila %', p_id; end if;
  if not fila.requiere_ok then raise exception 'La fila % no espera tu OK', p_id; end if;
  if fila.estado not in ('propuesta', 'decidida', 'alerta') then
    raise exception 'La fila % ya está %', p_id, fila.estado;
  end if;
  update public.amz_recomendaciones
     set estado = p_decision, decidido_en = now(),
         nota_decision = coalesce(nullif(trim(p_nota), ''), 'Desde el Hub')
   where id = p_id;
  return jsonb_build_object('id', p_id, 'estado', p_decision);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['amz_panel_cerebro()', 'amz_panel_decidir(bigint, text, text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 011b · estados que usan las tareas del cerebro. Hasta hoy el CHECK solo
-- admitía propuesta/aprobada/rechazada/ejecutada/caducada, y las filas con
-- 'decidida', 'alerta' o 'informe' se rechazaban sin que nadie lo viera.
alter table public.amz_recomendaciones drop constraint if exists amz_recomendaciones_estado_check;
alter table public.amz_recomendaciones add constraint amz_recomendaciones_estado_check check (estado = any (array[
  'propuesta','aprobada','rechazada','ejecutada','caducada',
  'decidida','alerta','informe','descartada','lanzamiento','traspasado']));
