-- Pruebas de 019. Datos sintéticos; termina con una excepción a propósito para
-- deshacerlo todo. Debe acabar en «PRUEBAS_019_OK L1 L2 L3».
--  L1 · 2 ventas a 7,49 (ingreso 6,19 + IVA 1,30), comisión −1,82, logística −3,71,
--       otros −0,06, sin anuncios propios → recupero = 6,19 − 5,59 = 0,60 €/ud.
--  L2 · clasificar_skus lo marca 'liquidar' con «En liquidación…».
--  L3 · LA TRAMPA: con un anuncio de OTRO producto en el periodo, el recupero
--       sigue en 0,60 (con el reparto por ventas bajaría). Visto fallar el
--       21-dic con amz_tacos_producto: FBASPB0110 pasaba de +4,16 a −2,14 €/ud.
do $$
declare e text := ''; k record; l record; h date := (select max(dia) from public.amz_ventas_linea);
begin
  insert into public.amz_documentos (clave, texto, meta, huella, bytes) values ('prueba', '', '{}', 'x', 0);
  insert into public.amz_costes (sku, es_familia, coste_unidad, desde, origen, confirmado) values ('ZZL1', false, 4.73, '2020-01-01', 'prueba', true);
  update public.amz_config set valor = jsonb_set(valor::jsonb, '{productos,ZZL1}', '{"pvp":7.49,"liquidacion":true}')::text where clave = 'ppc_productos';
  insert into public.amz_ventas_linea (dia, sku, pais, tipo, unidades, ingreso, iva, comision, logistica, otros, divisa, ref_linea, documento)
    values (h - 3, 'ZZL1', 'ES', 'venta', 1, 6.19, 1.30, -1.82, -3.71, -0.06, 'EUR', 'zzl1a', 'prueba'),
           (h - 4, 'ZZL1', 'ES', 'venta', 1, 6.19, 1.30, -1.82, -3.71, -0.06, 'EUR', 'zzl1b', 'prueba');
  insert into public.amz_publicidad_dia (dia, pais, campana, sku, impresiones, clics, gasto, ventas, pedidos, divisa, documento)
    values (h - 3, 'ES', 'zz', 'ZZOTRO', 100, 10, 50, 0, 0, 'EUR', 'prueba');
  select * into l from public.amz_liquidacion_caja(60) where sku = 'ZZL1';
  if l.recupero_ud is distinct from 0.60 then e := e || ' L1/L3:' || coalesce(l.recupero_ud::text,'null'); end if;
  select * into k from public.amz_clasificar_skus(60) where sku = 'ZZL1';
  if k.clase is distinct from 'liquidar' or k.motivo not like 'En liquidación%' then e := e || ' L2:' || coalesce(k.clase,'null'); end if;
  if e = '' then raise exception 'PRUEBAS_019_OK L1 L2 L3'; end if;
  raise exception 'PRUEBAS_019_FALLAN%', e;
end $$;
