-- Tarea diaria del recolector de dinero (amz-finanzas, Finances API 2024-06-19).
-- Aplicada el 3-dic-2026. Vuelve a pedir los últimos 10 días cada mañana: las
-- ventas aplazadas y los reembolsos llegan con su fecha real días después, y
-- repetir un día no duplica (referencia = huella del transactionId + ítem).
-- 05:47 UTC = 06:47 en Madrid en invierno, media hora después del recolector
-- de inventario y pedidos (05:17).
select cron.schedule('amz-finanzas-diario', '47 5 * * *', $$
  select net.http_post(
    url := 'https://hqmshjjhzwkuumoiksou.supabase.co/functions/v1/amz-finanzas?accion=cargar&dias=10',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-recolector-key', (select valor from public.amz_config where clave='recolector_key')),
    timeout_milliseconds := 140000);
$$);
