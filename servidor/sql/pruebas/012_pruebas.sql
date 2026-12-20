-- Pruebas de 012 (cerebro afinado). Datos 100 % sintéticos (SKU ZZ…).
-- Se ejecutan dentro de un bloque que termina con una excepción a propósito:
-- así TODO lo insertado se deshace y el mensaje trae el resultado.
-- Se corre en el SQL Editor de Supabase o con execute_sql. Debe terminar con
-- «PRUEBAS_012_OK …». Cualquier otro mensaje es un fallo.
--
-- Aritmética a mano:
--  E1 mejora clara: antes 28 uds en 28 días (1/día), después 56 (2/día).
--     Esperado 1,0 → cambio +100 % → nota 2, 'mejoro'.
--  E2 empate: 1/día antes y después → cambio 0 → nota 0, 'igual'.
--  E3 muestra insuficiente: 5 uds en cada ventana (< 10) → 'no_concluyente', nota null.
--  E4 no aplicada: estado 'propuesta' → 'no_aplicada', nota null.
--  E5 temporada: marzo 1/día, abril 2/día (2026); el año anterior igual
--     (marzo 1/día, abril 2/día) → esperado 1 × 2/1 = 2 → cambio 0 → 'igual'.
--     SIN el ajuste saldría +100 % → 'mejoro': la prueba lo comprueba también.
--  E6 ACOS (bajar es mejorar): antes 100/200 = 0,50, después 50/200 = 0,25 →
--     cambio −50 % → invertido +50 % → nota 2.
--  C1 clasificación con la trampa del IVA: 10 uds, ingreso 121 con iva 0
--     (el IVA va dentro), comisión −15, logística −55, coste 1 €/ud, anuncios
--     10 € medidos.
--     Bien: sin IVA 121/1,21 = 100; 100 − 70 − 10 = 20; − 10 anuncios = 10
--           → 10 % → 'optimizar'.
--     Mal (ingreso sin corregir): 121 − 70 − 10 − 10 = 31 → 31/121 = 25,6 %
--           → 'mantener'. La prueba exige 'optimizar'.
--  R1 reposición: ver la prueba aparte en tests (usa la foto real de inventario).
do $$
declare d0 date := date '2026-10-01'; d5 date := date '2026-04-01'; i int; x jsonb; e text := '';
        id1 bigint; id2 bigint; id3 bigint; id4 bigint; id5 bigint; id6 bigint; k record;
begin
  insert into public.amz_documentos (clave, texto, meta, huella, bytes) values ('prueba', '', '{}', 'x', 0);
  insert into public.amz_costes (sku, es_familia, coste_unidad, desde, origen, confirmado)
  values ('ZZT1', false, 1, '2020-01-01', 'prueba', true), ('ZZT2', false, 1, '2020-01-01', 'prueba', true),
         ('ZZT3', false, 1, '2020-01-01', 'prueba', true), ('ZZT5', false, 1, '2020-01-01', 'prueba', true),
         ('ZZC1', false, 1, '2020-01-01', 'prueba', true);
  for i in 0..27 loop
    insert into public.amz_ventas_linea (dia, sku, pais, tipo, unidades, ingreso, iva, comision, logistica, otros, divisa, ref_linea, documento) values
      (d0 - 28 + i, 'ZZT1', 'ES', 'venta', 1, 10, 2.1, -2, -3, 0, 'EUR', 'zz1a' || i, 'prueba'),
      (d0 + i,      'ZZT1', 'ES', 'venta', 2, 20, 4.2, -4, -6, 0, 'EUR', 'zz1b' || i, 'prueba'),
      (d0 - 28 + i, 'ZZT2', 'ES', 'venta', 1, 10, 2.1, -2, -3, 0, 'EUR', 'zz2a' || i, 'prueba'),
      (d0 + i,      'ZZT2', 'ES', 'venta', 1, 10, 2.1, -2, -3, 0, 'EUR', 'zz2b' || i, 'prueba'),
      (d5 - 28 + i, 'ZZT5', 'ES', 'venta', 1, 10, 2.1, -2, -3, 0, 'EUR', 'zz5a' || i, 'prueba'),
      (d5 + i,      'ZZT5', 'ES', 'venta', 2, 20, 4.2, -4, -6, 0, 'EUR', 'zz5b' || i, 'prueba'),
      (d5 - 365 - 28 + i, 'ZZT5', 'ES', 'venta', 1, 10, 2.1, -2, -3, 0, 'EUR', 'zz5c' || i, 'prueba'),
      (d5 - 365 + i,      'ZZT5', 'ES', 'venta', 2, 20, 4.2, -4, -6, 0, 'EUR', 'zz5d' || i, 'prueba');
  end loop;
  for i in 0..4 loop
    insert into public.amz_ventas_linea (dia, sku, pais, tipo, unidades, ingreso, iva, comision, logistica, otros, divisa, ref_linea, documento) values
      (d0 - 20 + i, 'ZZT3', 'ES', 'venta', 1, 10, 2.1, -2, -3, 0, 'EUR', 'zz3a' || i, 'prueba'),
      (d0 + i,      'ZZT3', 'ES', 'venta', 1, 10, 2.1, -2, -3, 0, 'EUR', 'zz3b' || i, 'prueba');
  end loop;
  insert into public.amz_publicidad_dia (dia, pais, campana, sku, impresiones, clics, gasto, ventas, pedidos, divisa, documento) values
    (d0 - 10, 'ES', 'zz', 'ZZT6', 1000, 50, 100, 200, 10, 'EUR', 'prueba'),
    (d0 + 10, 'ES', 'zz', 'ZZT6', 1000, 50, 50, 200, 10, 'EUR', 'prueba');

  insert into public.amz_recomendaciones (modulo, cerebro, sku, accion, motivo, confianza, estado, metrica, datos)
    values ('prueba', 'operativo', 'ZZT1', 'p', 'prueba', 'alta', 'ejecutada', 'unidades_dia', jsonb_build_object('aplicada_en', d0)) returning id into id1;
  insert into public.amz_recomendaciones (modulo, cerebro, sku, accion, motivo, confianza, estado, metrica, datos)
    values ('prueba', 'operativo', 'ZZT2', 'p', 'prueba', 'alta', 'ejecutada', 'unidades_dia', jsonb_build_object('aplicada_en', d0)) returning id into id2;
  insert into public.amz_recomendaciones (modulo, cerebro, sku, accion, motivo, confianza, estado, metrica, datos)
    values ('prueba', 'operativo', 'ZZT3', 'p', 'prueba', 'alta', 'ejecutada', 'unidades_dia', jsonb_build_object('aplicada_en', d0)) returning id into id3;
  insert into public.amz_recomendaciones (modulo, cerebro, sku, accion, motivo, confianza, estado, metrica, datos)
    values ('prueba', 'operativo', 'ZZT1', 'p', 'prueba', 'alta', 'propuesta', 'unidades_dia', jsonb_build_object('aplicada_en', d0)) returning id into id4;
  insert into public.amz_recomendaciones (modulo, cerebro, sku, accion, motivo, confianza, estado, metrica, datos)
    values ('prueba', 'operativo', 'ZZT5', 'p', 'prueba', 'alta', 'ejecutada', 'unidades_dia', jsonb_build_object('aplicada_en', d5)) returning id into id5;
  insert into public.amz_recomendaciones (modulo, cerebro, sku, accion, motivo, confianza, estado, metrica, datos)
    values ('prueba', 'operativo', 'ZZT6', 'p', 'prueba', 'alta', 'ejecutada', 'acos', jsonb_build_object('aplicada_en', d0)) returning id into id6;

  x := public.amz_evaluar_decision(id1);
  if x->>'resultado' <> 'mejoro' or (x->>'puntuacion')::int <> 2 then e := e || ' E1:' || x::text; end if;
  x := public.amz_evaluar_decision(id2);
  if x->>'resultado' <> 'igual' or (x->>'puntuacion')::int <> 0 then e := e || ' E2:' || x::text; end if;
  x := public.amz_evaluar_decision(id3);
  if x->>'resultado' <> 'no_concluyente' or x->>'puntuacion' is not null then e := e || ' E3:' || x::text; end if;
  x := public.amz_evaluar_decision(id4);
  if x->>'resultado' <> 'no_aplicada' then e := e || ' E4:' || x::text; end if;
  x := public.amz_evaluar_decision(id5);
  if x->>'resultado' <> 'igual' then e := e || ' E5:' || x::text; end if;
  -- E5 en la otra dirección: sin el ajuste (esperado = antes) sería +100 %.
  if not ((x->'despues'->>'valor')::numeric / (x->'antes'->>'valor')::numeric >= 1.2) then e := e || ' E5b'; end if;
  x := public.amz_evaluar_decision(id6);
  if (x->>'puntuacion')::int is distinct from 2 then e := e || ' E6:' || x::text; end if;
  if (select resultado from public.amz_recomendaciones where id = id1) <> 'mejoro' then e := e || ' E1-guardado'; end if;

  -- C1: con amz_publicidad_dia con datos en la ventana, los anuncios son medidos.
  insert into public.amz_ventas_linea (dia, sku, pais, tipo, unidades, ingreso, iva, comision, logistica, otros, divisa, ref_linea, documento)
    select (select max(dia) from public.amz_ventas_linea) - 5, 'ZZC1', 'ES', 'venta', 10, 121, 0, -15, -55, 0, 'EUR', 'zzc1', 'prueba';
  insert into public.amz_publicidad_dia (dia, pais, campana, sku, impresiones, clics, gasto, ventas, pedidos, divisa, documento)
    select (select max(dia) from public.amz_ventas_linea) - 5, 'ES', 'zz', 'ZZC1', 100, 10, 10, 0, 0, 'EUR', 'prueba';
  select * into k from public.amz_clasificar_skus(60) where sku = 'ZZC1';
  if k.clase <> 'optimizar' or k.neto_pct <> 0.1 then e := e || format(' C1:%s %s', k.clase, k.neto_pct); end if;
  -- C1 en la otra dirección: con el ingreso sin corregir saldría 'mantener'.
  if not ((121 - 70 - 10 - 10) / 121.0 >= 0.15) then e := e || ' C1b'; end if;

  if e = '' then raise exception 'PRUEBAS_012_OK E1 E2 E3 E4 E5 E6 C1'; end if;
  raise exception 'PRUEBAS_012_FALLAN%', e;
end $$;

-- Blindaje del panel: debe terminar con «BLINDAJE_OK».
do $$ declare e text := ''; begin
  perform set_config('request.jwt.claims', json_build_object('sub','78da8e11-b6ba-422d-a9df-fd58ff8c0469','role','authenticated')::text, true);
  begin perform public.amz_panel_cerebro_modo('ppc','activo',null); e := e || ' activo-sin-confirmar-paso'; exception when others then null; end;
  begin perform public.amz_panel_subir_documento('poe','x.csv', E'order-id,buyer-email\n1,a'); e := e || ' compradores-paso'; exception when others then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-000000000000','role','authenticated')::text, true);
  begin perform public.amz_panel_cerebro_pausa(true); e := e || ' otro-usuario-paso'; exception when others then null; end;
  if e = '' then raise exception 'BLINDAJE_OK'; end if; raise exception 'BLINDAJE_FALLA%', e; end $$;
