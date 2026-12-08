-- Amazon Ads API · aplicado en gestion-arestora el 2-dic-2026 (migración
-- ads_api_guardar_secreto). Se versiona para que el repositorio coincida con
-- producción.
--
-- El refresh token de Amazon Ads vive en Supabase Vault con el nombre
-- ADS_LWA_REFRESH_TOKEN. Estas dos funciones son la única puerta, y solo las
-- puede ejecutar service_role (las funciones del servidor). El client secret
-- NO está aquí: es el secreto de funciones ADS_LWA_CLIENT_SECRET.

create or replace function public.ads_guardar_secreto(p_nombre text, p_valor text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_nombre;
  if v_id is null then
    perform vault.create_secret(p_valor, p_nombre, 'Amazon Ads API (LWA)');
  else
    perform vault.update_secret(v_id, p_valor);
  end if;
end $$;
revoke all on function public.ads_guardar_secreto(text,text) from public, anon, authenticated;
grant execute on function public.ads_guardar_secreto(text,text) to service_role;

create or replace function public.ads_leer_secreto(p_nombre text)
returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_nombre limit 1
$$;
revoke all on function public.ads_leer_secreto(text) from public, anon, authenticated;
grant execute on function public.ads_leer_secreto(text) to service_role;

-- Configuración del agente 5 (amz-ppc). amz_config.ppc_productos guarda, por
-- SKU, el ACOS objetivo (N4), la contribución por unidad, el PVP de referencia,
-- la conversión de partida y si está en liquidación; más el tope mensual
-- (250 €), la puja mínima y las campañas excluidas (reposicionamiento). Valores
-- vigentes a 3-dic-2026 en AGENTES.md §3 y §4. amz_config.ppc_informes_ES
-- guarda los ids de los últimos informes pedidos.
