-- 013 · Gasto diario de anuncios por SKU (20-dic-2026). Aplicada en gestion-arestora.
-- amz-ppc pide cada mañana el informe diario de los últimos 14 días y, 40
-- minutos después, lo lee y sustituye esos días en amz_publicidad_dia (Amazon
-- corrige los últimos días). Cuando amz_publicidad_dia cubra 60 días seguidos,
-- amz_tacos_producto deja de repartir los anuncios por ventas y los mide.
-- 05:23 / 06:03 UTC = 06:23 / 07:03 en Madrid en invierno.
select cron.schedule('amz-ppc-diario-crear', '23 5 * * *', $c$
  select net.http_post(
    url := 'https://hqmshjjhzwkuumoiksou.supabase.co/functions/v1/amz-ppc?accion=diario_crear',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-recolector-key', (select valor from public.amz_config where clave='recolector_key')),
    timeout_milliseconds := 60000);
$c$);
select cron.schedule('amz-ppc-diario-leer', '3 6 * * *', $c$
  select net.http_post(
    url := 'https://hqmshjjhzwkuumoiksou.supabase.co/functions/v1/amz-ppc?accion=diario_leer',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-recolector-key', (select valor from public.amz_config where clave='recolector_key')),
    timeout_milliseconds := 120000);
$c$);
