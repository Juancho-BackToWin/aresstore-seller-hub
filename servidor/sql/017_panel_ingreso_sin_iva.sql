-- 017 · «En vivo» y el Cerebro miden igual el ingreso sin IVA (21-dic-2026)
--
-- Fallo encontrado en la verificación de datos del 21-dic: en ventas y reembolsos
-- que Amazon liquida sin desglose de impuesto (Finances API sin «Tax» separado),
-- la columna ingreso de amz_ventas_linea lleva el precio CON IVA y la columna iva
-- va a 0. Medido del 24-nov al 21-dic en España: 23 líneas, p. ej. FBA0103 a
-- 14,47 €/ud «sin IVA» cuando el resto de sus líneas da 12,08 €.
--
-- El Cerebro (amz_contribucion_mes) ya calculaba bien: neto = (ingreso + iva) /
-- (1 + tipo del país). Las funciones de «En vivo» sumaban la columna ingreso tal
-- cual, así que la misma pantalla del Hub decía dos cosas distintas:
--   1-20 dic · ingresos sin IVA: En vivo 1.189,15 € · Cerebro 1.136,87 € (+52,28 €)
--   1-20 dic · margen de producto: En vivo inflado en la misma cuantía.
--
-- Arreglo: en ventas y reembolsos, las dos funciones del panel devuelven el
-- ingreso con el mismo cálculo que el Cerebro, y el iva como la diferencia, para
-- que ingreso + iva siga siendo exactamente lo que cobró Amazon. El resto de
-- tipos (ajustes, liquidaciones, tarifas) no cambia.

create or replace function public.amz_panel_ventas_dia(p_desde date default null)
returns table (dia date, pais text, sku text, tipo text, unidades bigint, ingreso numeric,
               iva numeric, comision numeric, logistica numeric, otros numeric, divisa text, lineas bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.amz_exigir_titular();
  return query
    with l as (
      select v.*,
             case when v.tipo in ('venta','reembolso')
                  then (v.ingreso + v.iva) / (1 + public.amz_iva_tasa(v.pais))
                  else v.ingreso end as neto
      from public.amz_ventas_linea v
      where p_desde is null or v.dia >= p_desde
    )
    select l.dia, l.pais, l.sku, l.tipo, sum(l.unidades)::bigint,
           sum(l.neto), sum(l.ingreso + l.iva - l.neto),
           sum(l.comision), sum(l.logistica), sum(l.otros), l.divisa, count(*)::bigint
    from l
    group by l.dia, l.pais, l.sku, l.tipo, l.divisa
    order by l.dia, l.pais, l.sku, l.tipo;
end;
$$;

create or replace function public.amz_panel_margen_sku(p_desde date, p_hasta date default null)
returns table (sku text, pais text, unidades bigint, ingreso numeric, comision numeric,
               logistica numeric, otros numeric, coste_unidad numeric, coste_producto numeric,
               margen numeric, sin_coste boolean, desde date, hasta date)
language plpgsql stable security definer set search_path = ''
as $$
declare v_hasta date;
begin
  perform public.amz_exigir_titular();
  v_hasta := coalesce(p_hasta, (select max(dia) from public.amz_ventas_linea));
  return query
    with v as (
      select l.sku, l.pais,
             sum(case when l.tipo='venta' then l.unidades
                      when l.tipo='reembolso' then -abs(l.unidades) else 0 end)::bigint as u,
             sum(case when l.tipo in ('venta','reembolso')
                      then (l.ingreso + l.iva) / (1 + public.amz_iva_tasa(l.pais))
                      else l.ingreso end) as ing,
             sum(l.comision) as com, sum(l.logistica) as log, sum(l.otros) as otr
      from public.amz_ventas_linea l
      where l.dia between p_desde and v_hasta
        and l.sku is not null and l.sku <> '(cuenta)'
        and l.tipo <> 'publicidad'
      group by l.sku, l.pais
    )
    select v.sku, v.pais, v.u, v.ing, round(v.com,2), round(v.log,2), round(v.otr,2),
           public.amz_coste_unidad(v.sku),
           round(v.u * public.amz_coste_unidad(v.sku), 2),
           case when public.amz_coste_unidad(v.sku) is null then null
                else round(v.ing + v.com + v.log + v.otr - v.u * public.amz_coste_unidad(v.sku), 2) end,
           public.amz_coste_unidad(v.sku) is null,
           p_desde, v_hasta
    from v
    order by v.ing desc;
end;
$$;

revoke all on function public.amz_panel_ventas_dia(date) from public, anon;
revoke all on function public.amz_panel_margen_sku(date, date) from public, anon;
grant execute on function public.amz_panel_ventas_dia(date) to authenticated;
grant execute on function public.amz_panel_margen_sku(date, date) to authenticated;

-- Sin redondear el ingreso: el Hub redondea al pintar y así los totales
-- cuadran al céntimo con el Cerebro (redondeando por fila salían 2 céntimos).

-- Prueba (vista en rojo antes de aplicar: 1.189,15 frente a 1.136,87):
-- el ingreso sin IVA de «En vivo» de 1-20 dic tiene que ser el del Cerebro.
