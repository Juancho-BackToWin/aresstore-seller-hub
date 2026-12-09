-- 006 · Vistas del negocio para el Hub (fase 2 del prompt maestro, 28-nov-2026)
--
-- Tres funciones de solo lectura, con la misma puerta que las de 004
-- (SECURITY DEFINER + amz_exigir_titular()) y solo cifras agregadas:
--
--   amz_panel_margen_sku(desde, hasta)  · margen por SKU y país, medido con el
--       informe de transacciones (amz_ventas_linea). Coste de producto de
--       amz_costes: primero el SKU exacto y si no, la familia más larga por
--       prefijo. Las unidades «amzn.gr.<SKU>-…» (reacondicionadas) cuestan lo
--       de su SKU base. SIN COSTE → margen NULL (nunca cero).
--   amz_panel_cobertura()  · días de stock por SKU con el ritmo de venta de
--       TODOS los países de los 30 días que acaban en el último día con
--       transacciones (hoy, 23-nov). Banderas N10: < 28 y > 120 días.
--   amz_panel_efecto_decisiones()  · para cada decisión con SKU, unidades de
--       España 7/14/30 días antes y después (amz_pedidos_api); NULL si la
--       ventana aún no se ha cumplido.
--
-- Lo que NO hacen (y la pantalla lo dice):
--   · El gasto de publicidad no se reparte por SKU: en las transacciones llega
--     como factura de la cuenta (sku '(cuenta)'). Va aparte, por país y mes.
--   · Después del último día de transacciones no hay comisiones ni logística
--     medidas: margen solo hasta ese día.

create or replace function public.amz_coste_unidad(p_sku text)
returns numeric
language sql stable security definer set search_path = ''
as $$
  with base as (
    select coalesce(substring(p_sku from '^amzn\.gr\.([A-Za-z0-9]+)-'), p_sku) as s
  )
  select c.coste_unidad
  from public.amz_costes c, base
  where (not c.es_familia and c.sku = base.s)
     or (c.es_familia and base.s like c.sku || '%')
  order by c.es_familia, length(c.sku) desc, c.desde desc
  limit 1;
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
             sum(l.ingreso) as ing, sum(l.comision) as com, sum(l.logistica) as log,
             sum(l.otros) as otr
      from public.amz_ventas_linea l
      where l.dia between p_desde and v_hasta
        and l.sku is not null and l.sku <> '(cuenta)'
        and l.tipo <> 'publicidad'
      group by l.sku, l.pais
    )
    select v.sku, v.pais, v.u, round(v.ing,2), round(v.com,2), round(v.log,2), round(v.otr,2),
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

create or replace function public.amz_panel_cobertura()
returns table (sku text, asin text, fecha_foto date, stock integer, ventas_30 bigint,
               ritmo_dia numeric, dias numeric, bandera text, ritmo_hasta date)
language plpgsql stable security definer set search_path = ''
as $$
declare v_corte date; v_foto date;
begin
  perform public.amz_exigir_titular();
  v_corte := (select max(dia) from public.amz_ventas_linea);
  v_foto := (select max(x.fecha_foto) from public.amz_inventario_foto x
             where x.documento like 'spapi/inventario/ES/%');
  return query
    with st as (
      -- Solo disponibles (8-dic): las reservadas son sobre todo pedidos de
      -- cliente ya vendidos y aún sin salir; sumarlas inflaba la cobertura
      -- (FBA0500 el 28-nov: 144 en vez de 116 uds, 160 días en vez de ~128).
      select i.sku, i.edad->>'asin' as asin, coalesce(i.disponibles,0) as stock
      from public.amz_inventario_foto i
      where i.documento like 'spapi/inventario/ES/%' and i.fecha_foto = v_foto
    ), ve as (
      select l.sku,
             sum(case when l.tipo='venta' then l.unidades
                      when l.tipo='reembolso' then -abs(l.unidades) else 0 end)::bigint as u
      from public.amz_ventas_linea l
      where l.dia > v_corte - 30 and l.dia <= v_corte
      group by l.sku
    )
    select st.sku, st.asin, v_foto, st.stock, coalesce(ve.u,0),
           round(greatest(coalesce(ve.u,0),0) / 30.0, 3),
           case when coalesce(ve.u,0) > 0 then round(st.stock / (ve.u / 30.0), 0) end,
           case when st.stock = 0 then 'sin stock'
                when coalesce(ve.u,0) <= 0 then 'sin ventas'
                when st.stock / (ve.u / 30.0) < 28 then '< 28 días'
                when st.stock / (ve.u / 30.0) > 120 then '> 120 días'
                else 'ok' end,
           v_corte
    from st left join ve on ve.sku = st.sku
    order by st.stock desc;
end;
$$;

create or replace function public.amz_panel_efecto_decisiones()
returns table (id bigint, decidido date, modulo text, sku text, accion text, estado text,
               antes_7 bigint, despues_7 bigint, antes_14 bigint, despues_14 bigint,
               antes_30 bigint, despues_30 bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  perform public.amz_exigir_titular();
  return query
    with d as (
      select r.id, (coalesce(r.decidido_en, r.creada) at time zone 'Europe/Madrid')::date as dd,
             r.modulo, r.sku, r.accion, r.estado
      from public.amz_recomendaciones r
      where r.sku is not null and r.estado = 'ejecutada'
    ), p as (
      select x.sku, (x.fecha_compra at time zone 'Europe/Madrid')::date as dia, x.unidades
      from public.amz_pedidos_api x where x.estado <> 'Canceled'
    )
    select d.id, d.dd, d.modulo, d.sku, d.accion, d.estado,
      (select coalesce(sum(p.unidades),0) from p where p.sku=d.sku and p.dia >= d.dd-7  and p.dia < d.dd)::bigint,
      case when v_hoy >= d.dd+7  then (select coalesce(sum(p.unidades),0) from p where p.sku=d.sku and p.dia >= d.dd and p.dia < d.dd+7) end::bigint,
      (select coalesce(sum(p.unidades),0) from p where p.sku=d.sku and p.dia >= d.dd-14 and p.dia < d.dd)::bigint,
      case when v_hoy >= d.dd+14 then (select coalesce(sum(p.unidades),0) from p where p.sku=d.sku and p.dia >= d.dd and p.dia < d.dd+14) end::bigint,
      (select coalesce(sum(p.unidades),0) from p where p.sku=d.sku and p.dia >= d.dd-30 and p.dia < d.dd)::bigint,
      case when v_hoy >= d.dd+30 then (select coalesce(sum(p.unidades),0) from p where p.sku=d.sku and p.dia >= d.dd and p.dia < d.dd+30) end::bigint
    from d
    order by d.id desc;
end;
$$;

revoke all on function public.amz_coste_unidad(text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['amz_panel_margen_sku(date,date)', 'amz_panel_cobertura()', 'amz_panel_efecto_decisiones()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
