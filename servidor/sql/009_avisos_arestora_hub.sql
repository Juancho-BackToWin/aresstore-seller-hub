-- 009 · Avisos del seller en «Te necesita» del Arestora Hub (14-dic-2026)
--
-- Qué hace: cada 15 minutos lee las propuestas que esperan el OK de Juancho
-- (amz_recomendaciones con estado 'propuesta') y publica SOLO su texto en el
-- panel 'seller' del Arestora Hub (proyecto Supabase captacion-arestora),
-- llamando a su función hub_recibir con una ficha secreta.
--
-- Qué NO sale de aquí: importes (impacto_eur_mes), datos de pedidos, compradores,
-- stock ni ninguna otra tabla. Solo: número de fila, país y el texto de la acción.
--
-- La ficha vive en Vault (secreto 'hub_ficha_seller'); el Hub guarda solo su
-- huella sha256 en hub_fichas. Si se rota: nuevo secreto aquí + nueva huella allí.

-- 1 · ficha (solo se crea si no existe)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'hub_ficha_seller') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'hub_ficha_seller',
      'Ficha con la que el seller publica el panel seller en el Arestora Hub (hub_recibir)');
  end if;
end $$;

-- 2 · lo que se publica (función pura: se puede consultar sin enviar nada)
create or replace function public.amz_hub_avisos()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'generado', now(),
    'total', (select count(*) from public.amz_recomendaciones where estado = 'propuesta'),
    'pendientes', coalesce((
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

-- 3 · envío al Hub
create or replace function public.amz_hub_publicar()
returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  ficha text;
  -- clave pública (anon) de captacion-arestora: no es secreta; el permiso lo da la ficha
  anon constant text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRlbHJ0eHl0bG50enB3b2J5Y2FkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNDkzMTksImV4cCI6MjEwMzkyNTMxOX0.Us56HyAjrDWI2e6BzmlXGHbP51ovKc4Ww5ekO6t4lsY';
begin
  select decrypted_secret into ficha from vault.decrypted_secrets where name = 'hub_ficha_seller';
  if ficha is null then raise exception 'amz_hub_publicar: falta el secreto hub_ficha_seller'; end if;
  return net.http_post(
    url := 'https://delrtxytlntzpwobycad.supabase.co/rest/v1/rpc/hub_recibir',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', anon, 'Authorization', 'Bearer ' || anon),
    body := jsonb_build_object('p_panel', 'seller', 'p_ficha', ficha, 'p_datos', public.amz_hub_avisos()),
    timeout_milliseconds := 15000);
end $$;

revoke all on function public.amz_hub_avisos() from public, anon, authenticated;
revoke all on function public.amz_hub_publicar() from public, anon, authenticated;

-- 4 · cada 15 minutos (minutos 4, 19, 34, 49 para no coincidir con otros trabajos)
select cron.unschedule('amz-hub-avisos') where exists (select 1 from cron.job where jobname = 'amz-hub-avisos');
select cron.schedule('amz-hub-avisos', '4,19,34,49 * * * *', $$select public.amz_hub_publicar()$$);
