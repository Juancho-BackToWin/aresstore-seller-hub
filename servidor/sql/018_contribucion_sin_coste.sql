-- 018 · La contribución del Cerebro no cuenta a coste cero lo que no tiene coste (21-dic-2026)
--
-- Verificación de datos del Hub (fila 250): amz_contribucion_mes sumaba en la
-- contribución de productos los SKU sin coste conocido (FBA0101, FBA0102, perlas
-- FBASPB, FBANS0105) como si su coste fuese 0. Diciembre 1-20 salía +9,45 € cuando
-- con los costes conocidos es −17,74 €. «En vivo» ya los dejaba fuera del margen:
-- las dos pantallas daban cifras distintas para lo mismo.
--
-- Arreglo: la contribución de productos (y con ella antes de fijos y beneficio)
-- solo suma los SKU con coste. Las ventas sin IVA y las unidades siguen siendo
-- todas, y unidades_sin_coste dice cuántas se quedaron fuera. Cuando Juancho dé
-- los costes que faltan (fila 232), entran solas.
--
-- Prueba: 1-20 dic, contribución = −17,74 (antes 9,45) = suma del margen de
-- amz_panel_margen_sku con coste; noviembre igual en las dos funciones.

create or replace function public.amz_contribucion_mes(p_desde date, p_hasta date default null)
returns table(mes date, dias integer, completo boolean, ventas_sin_iva numeric, unidades bigint,
              coste_producto numeric, contribucion_productos numeric, tarifas_cuenta numeric,
              publicidad numeric, antes_de_fijos numeric, fijos numeric, beneficio numeric,
              unidades_sin_coste bigint)
language sql stable security definer set search_path to ''
as $function$
  with corte as (select coalesce(p_hasta, (select max(dia) from public.amz_ventas_linea)) h),
  l as (
    select date_trunc('month', v.dia)::date m, v.dia, v.tipo, v.sku, v.pais,
           (v.ingreso + v.iva) / (1 + public.amz_iva_tasa(v.pais)) neto,
           v.comision + v.logistica + v.otros cargos,
           case when v.tipo = 'venta' then v.unidades
                when v.tipo = 'reembolso' then -abs(v.unidades) else 0 end u,
           public.amz_coste_unidad(v.sku) cu
    from public.amz_ventas_linea v, corte
    where v.dia between p_desde and corte.h
  ), a as (
    select m, max(dia) ultimo,
      round(sum(neto) filter (where tipo in ('venta','reembolso')), 2) vsi,
      sum(u)::bigint uds,
      round(sum(u * coalesce(cu, 0)), 2) coste,
      round(coalesce(sum(neto + cargos - u * cu) filter (where sku <> '(cuenta)' and cu is not null), 0), 2) contrib,
      round(coalesce(sum(cargos) filter (where sku = '(cuenta)' and tipo <> 'publicidad'), 0), 2) tar,
      round(coalesce(sum(neto + cargos) filter (where tipo = 'publicidad'), 0), 2) pub,
      sum(u) filter (where cu is null and sku <> '(cuenta)')::bigint sin_coste
    from l group by m
  )
  select a.m, extract(day from a.ultimo)::int,
         a.ultimo >= (a.m + interval '1 month - 1 day')::date,
         a.vsi, a.uds, a.coste, a.contrib, a.tar, a.pub,
         a.contrib + a.tar + a.pub,
         coalesce((select sum(f.importe_mes) from public.amz_gastos_fijos f
                   where f.desde <= (a.m + interval '1 month - 1 day')::date
                     and (f.hasta is null or f.hasta >= a.m)), 0),
         a.contrib + a.tar + a.pub - coalesce((select sum(f.importe_mes) from public.amz_gastos_fijos f
                   where f.desde <= (a.m + interval '1 month - 1 day')::date
                     and (f.hasta is null or f.hasta >= a.m)), 0),
         coalesce(a.sin_coste, 0)
  from a order by a.m;
$function$;
