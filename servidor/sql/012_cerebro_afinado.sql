-- 012 · Cerebro Seller afinado (20-dic-2026). Aplicada en gestion-arestora.
--
-- Qué trae, para que los cálculos dejen de hacerse «a ojo» en los prompts:
--   · amz_iva_tasa(pais)            tipo de IVA por país (ES 21 %).
--   · amz_contribucion_mes(d,h)     resultado mes a mes con la fórmula escrita.
--   · amz_cobertura_sku()           cobertura por SKU (la del panel, sin sesión).
--   · amz_tacos_producto(d,h)       TACOS por producto (medido o prorrateado).
--   · amz_clasificar_skus(dias)     mantener / optimizar / dejar de reponer / liquidar.
--   · amz_brecha_cartera()          cuánto falta hasta el objetivo de beneficio.
--   · amz_reposicion_sku()          cuántas unidades mandar a Amazon por SKU.
--   · amz_evaluar_decision(id)      la nota de una decisión la pone el código.
--   · amz_aplicar_plazos_vencidos() las decisiones de Juancho con plazo vencido.
--   · amz_fuentes + amz_fuente_nivel(url)  fuentes fiables cerradas.
--   · plazo / si_no_responde en amz_recomendaciones.
--   · Control del cerebro en amz_config: cerebro_pausa, cerebro_modo,
--     cerebro_objetivo_mes, cerebro_reposicion.
--   · Panel: amz_panel_cerebro ampliado, pausa, modo, subir exportaciones.
--
-- FÓRMULA DEL DINERO (la única que vale a partir de hoy)
--   bruto           = ingreso + iva   (hay ventas que llegan con iva 0 y el
--                                      IVA dentro del ingreso: así cuadra igual)
--   sin IVA         = bruto / (1 + tasa del país)
--   contribución    = sin IVA + comisión + logística + otros − coste × unidades
--                     (unidades netas: ventas − reembolsos; cargos en negativo)
--   tarifas cuenta  = líneas tipo 'tarifa' con sku '(cuenta)' (almacenaje,
--                     retiradas y otras que Amazon no imputa a un producto)
--   publicidad      = líneas tipo 'publicidad'
--   antes de fijos  = contribución + tarifas cuenta + publicidad
--   beneficio       = antes de fijos − fijos del mes (amz_gastos_fijos)

alter table public.amz_recomendaciones
  add column if not exists plazo date,
  add column if not exists si_no_responde text;

-- ---------------------------------------------------------------- IVA
create or replace function public.amz_iva_tasa(p_pais text) returns numeric
language sql immutable set search_path = '' as $$
  select case upper(coalesce(p_pais, 'ES'))
    when 'IT' then 0.22 when 'FR' then 0.20 when 'DE' then 0.19 when 'PL' then 0.23
    when 'SE' then 0.25 when 'IE' then 0.23 when 'NL' then 0.21 when 'BE' then 0.21
    else 0.21 end;
$$;

-- ---------------------------------------------------------------- resultado por mes
create or replace function public.amz_contribucion_mes(p_desde date, p_hasta date default null)
returns table(mes date, dias integer, completo boolean, ventas_sin_iva numeric, unidades bigint,
              coste_producto numeric, contribucion_productos numeric, tarifas_cuenta numeric,
              publicidad numeric, antes_de_fijos numeric, fijos numeric, beneficio numeric,
              unidades_sin_coste bigint)
language sql stable security definer set search_path = '' as $$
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
      round(sum(neto + cargos - u * coalesce(cu, 0)) filter (where sku <> '(cuenta)'), 2) contrib,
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
$$;

-- ---------------------------------------------------------------- cobertura
create or replace function public.amz_cobertura_sku()
returns table(sku text, asin text, fecha_foto date, stock integer, entrantes integer, ventas_30 bigint,
              ventas_90 bigint, ritmo_dia numeric, dias numeric, bandera text, ritmo_hasta date)
language plpgsql stable security definer set search_path = '' as $$
declare v_corte date; v_foto date;
begin
  v_corte := (select max(dia) from public.amz_ventas_linea);
  v_foto := (select max(x.fecha_foto) from public.amz_inventario_foto x
             where x.documento like 'spapi/inventario/ES/%');
  return query
    with st as (
      -- Solo disponibles (regla del 8-dic): las reservadas son pedidos ya vendidos.
      select i.sku, i.edad->>'asin' as asin, coalesce(i.disponibles,0) as stock, coalesce(i.entrantes,0) ent
      from public.amz_inventario_foto i
      where i.documento like 'spapi/inventario/ES/%' and i.fecha_foto = v_foto
    ), ve as (
      select l.sku,
        sum(case when l.dia > v_corte - 30 then case when l.tipo='venta' then l.unidades
                 when l.tipo='reembolso' then -abs(l.unidades) else 0 end else 0 end)::bigint u30,
        sum(case when l.tipo='venta' then l.unidades
                 when l.tipo='reembolso' then -abs(l.unidades) else 0 end)::bigint u90
      from public.amz_ventas_linea l
      where l.dia > v_corte - 90 and l.dia <= v_corte and l.pais = 'ES'
      group by l.sku
    )
    select st.sku, st.asin, v_foto, st.stock, st.ent, coalesce(ve.u30,0), coalesce(ve.u90,0),
           round(greatest(coalesce(ve.u30,0),0) / 30.0, 3),
           case when coalesce(ve.u30,0) > 0 then round(st.stock / (ve.u30 / 30.0), 0) end,
           case when st.stock = 0 then 'sin stock'
                when coalesce(ve.u30,0) <= 0 then 'sin ventas'
                when st.stock / (ve.u30 / 30.0) < 28 then '< 28 días'
                when st.stock / (ve.u30 / 30.0) > 120 then '> 120 días'
                else 'ok' end,
           v_corte
    from st left join ve on ve.sku = st.sku
    order by st.stock desc;
end; $$;

-- El panel deja de tener su propia copia del cálculo: lee el mismo.
create or replace function public.amz_panel_cobertura()
returns table(sku text, asin text, fecha_foto date, stock integer, ventas_30 bigint, ritmo_dia numeric,
              dias numeric, bandera text, ritmo_hasta date)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.amz_exigir_titular();
  return query select c.sku, c.asin, c.fecha_foto, c.stock, c.ventas_30, c.ritmo_dia, c.dias, c.bandera, c.ritmo_hasta
               from public.amz_cobertura_sku() c;
end; $$;

-- ---------------------------------------------------------------- TACOS por producto
-- Si amz_publicidad_dia cubre toda la ventana, el gasto por SKU es medido.
-- Si no, el gasto de anuncios de la cuenta se reparte por peso en ventas: eso
-- es una ESTIMACIÓN y la columna fuente lo dice ('prorrateo').
create or replace function public.amz_tacos_producto(p_desde date, p_hasta date)
returns table(sku text, ventas_con_iva numeric, gasto_publicidad numeric, tacos numeric, fuente text)
language sql stable security definer set search_path = '' as $$
  with v as (
    select l.sku, sum(l.ingreso + l.iva) bruto
    from public.amz_ventas_linea l
    where l.dia between p_desde and p_hasta and l.tipo in ('venta','reembolso') and l.sku <> '(cuenta)'
    group by l.sku
  ), tot as (select sum(bruto) b from v),
  pubc as (
    select -sum(l.comision + l.logistica + l.otros + (l.ingreso + l.iva) / (1 + public.amz_iva_tasa(l.pais))) g
    from public.amz_ventas_linea l where l.dia between p_desde and p_hasta and l.tipo = 'publicidad'
  ), pd as (
    select p.sku, sum(p.gasto) g from public.amz_publicidad_dia p
    where p.dia between p_desde and p_hasta and p.sku is not null group by p.sku
  ), hay_pd as (
    -- Medido solo si amz_publicidad_dia cubre la ventana ENTERA; con una parte
    -- se infravaloraría el gasto de los días que faltan.
    select coalesce((select min(p.dia) from public.amz_publicidad_dia p where p.sku is not null) <= p_desde, false)
           and exists (select 1 from pd) x)
  select v.sku, round(v.bruto, 2),
         round(case when (select x from hay_pd) then coalesce(pd.g, 0)
                    else coalesce((select g from pubc), 0) * v.bruto / nullif((select b from tot), 0) end, 2),
         round(case when (select x from hay_pd) then coalesce(pd.g, 0)
                    else coalesce((select g from pubc), 0) * v.bruto / nullif((select b from tot), 0) end
               / nullif(v.bruto, 0), 4),
         case when (select x from hay_pd) then 'medido' else 'prorrateo' end
  from v left join pd on pd.sku = v.sku
  union all
  select '(total)', round((select b from tot), 2), round(coalesce((select g from pubc), 0), 2),
         round(coalesce((select g from pubc), 0) / nullif((select b from tot), 0), 4), 'medido'
$$;

-- ---------------------------------------------------------------- clasificación (CEREBRO-SELLER §1 ter)
--   mantener          neto tras publicidad ≥ 15 % de las ventas sin IVA
--   optimizar         entre 5 % y 15 %
--   dejar_de_reponer  < 5 %
--   liquidar          stock sin ninguna venta en la ventana, o cobertura > 365 días
--   sin_coste         no se clasifica: falta el coste del producto
create or replace function public.amz_clasificar_skus(p_dias integer default 60)
returns table(sku text, unidades bigint, ventas_sin_iva numeric, contribucion numeric,
              publicidad numeric, fuente_publicidad text, neto numeric, neto_pct numeric,
              contribucion_ud numeric, stock integer, cobertura_dias numeric, clase text, motivo text)
language plpgsql stable security definer set search_path = '' as $$
declare v_hasta date; v_desde date;
begin
  v_hasta := (select max(dia) from public.amz_ventas_linea);
  v_desde := v_hasta - p_dias + 1;
  return query
  with v as (
    select l.sku,
      sum(case when l.tipo='venta' then l.unidades when l.tipo='reembolso' then -abs(l.unidades) else 0 end)::bigint u,
      sum((l.ingreso + l.iva) / (1 + public.amz_iva_tasa(l.pais))) filter (where l.tipo in ('venta','reembolso')) vsi,
      sum((l.ingreso + l.iva) / (1 + public.amz_iva_tasa(l.pais)) + l.comision + l.logistica + l.otros) c0
    from public.amz_ventas_linea l
    where l.dia between v_desde and v_hasta and l.sku <> '(cuenta)' and l.tipo <> 'publicidad'
    group by l.sku
  ), cob as (select * from public.amz_cobertura_sku()),
  base as (
    select coalesce(v.sku, cob.sku) s, coalesce(v.u, 0) u, coalesce(v.vsi, 0) vsi,
           v.c0 - coalesce(v.u, 0) * public.amz_coste_unidad(coalesce(v.sku, cob.sku)) contrib,
           public.amz_coste_unidad(coalesce(v.sku, cob.sku)) cu,
           cob.stock st, cob.dias cd
    from v full join cob on cob.sku = v.sku
  ), t as (select * from public.amz_tacos_producto(v_desde, v_hasta)),
  f as (
    select b.*, coalesce(t.gasto_publicidad, 0) pub, coalesce(t.fuente, 'sin_ventas') fu,
           b.contrib - coalesce(t.gasto_publicidad, 0) n
    from base b left join t on t.sku = b.s
  )
  select f.s, f.u, round(f.vsi, 2), round(f.contrib, 2), round(f.pub, 2), f.fu, round(f.n, 2),
         round(f.n / nullif(f.vsi, 0), 4),
         round(f.contrib / nullif(f.u, 0), 2),
         f.st, f.cd,
         case when f.cu is null then 'sin_coste'
              when coalesce(f.st, 0) > 0 and f.u <= 0 then 'liquidar'
              when f.cd > 365 then 'liquidar'
              when f.vsi <= 0 then 'sin_ventas'
              when f.n / f.vsi >= 0.15 then 'mantener'
              when f.n / f.vsi >= 0.05 then 'optimizar'
              else 'dejar_de_reponer' end,
         case when f.cu is null then 'Falta el coste de producto: no se puede saber si gana dinero'
              when coalesce(f.st, 0) > 0 and f.u <= 0 then format('%s uds en Amazon y ninguna venta en %s días', f.st, p_dias)
              when f.cd > 365 then format('Cobertura de %s días: más de un año de stock', f.cd)
              when f.vsi <= 0 then 'Sin ventas ni stock en España'
              else format('Gana %s %% de cada venta tras anuncios (%s)', round(100 * f.n / f.vsi, 1),
                          case when f.fu = 'prorrateo' then 'anuncios repartidos por ventas, estimado' else 'anuncios medidos' end) end
  from f
  where f.s is not null
  order by f.vsi desc nulls last;
end; $$;

-- ---------------------------------------------------------------- brecha de cartera
create or replace function public.amz_brecha_cartera()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_obj numeric; v_mes date; v_fijos numeric; v_meses jsonb; v_media numeric;
begin
  v_obj := coalesce((select valor::numeric from public.amz_config where clave = 'cerebro_objetivo_mes'), 500);
  v_mes := date_trunc('month', (now() at time zone 'Europe/Madrid'))::date;
  -- Los 3 últimos meses COMPLETOS.
  select jsonb_agg(jsonb_build_object('mes', c.mes, 'antes_de_fijos', c.antes_de_fijos) order by c.mes),
         round(avg(c.antes_de_fijos), 2)
    into v_meses, v_media
  from public.amz_contribucion_mes((v_mes - interval '3 months')::date, (v_mes - 1)) c
  where c.completo;
  v_fijos := coalesce((select sum(f.importe_mes) from public.amz_gastos_fijos f
                       where f.desde <= (v_mes + interval '1 month')::date
                         and (f.hasta is null or f.hasta >= (v_mes + interval '1 month')::date)), 0);
  return jsonb_build_object(
    'objetivo_mes', v_obj,
    'fijos_mes_siguiente', v_fijos,
    'fijos_estimados', exists (select 1 from public.amz_gastos_fijos f
                               where f.desde <= (v_mes + interval '1 month')::date
                                 and (f.hasta is null or f.hasta >= (v_mes + interval '1 month')::date)
                                 and f.origen ilike '%estimad%'),
    'meses', coalesce(v_meses, '[]'::jsonb),
    'antes_de_fijos_medio', v_media,
    'beneficio_medio', v_media - v_fijos,
    'brecha', v_obj - (v_media - v_fijos),
    'formula', 'brecha = objetivo − (media de los 3 últimos meses completos antes de fijos − fijos del mes siguiente)');
end; $$;

-- ---------------------------------------------------------------- reposición
-- Cuántas unidades mandar a Amazon España por SKU, para no quedarse corto
-- (rotura de stock y tarifa de inventario bajo por debajo de 28 días) ni
-- pasarse (almacenaje y stock parado). Parámetros en amz_config
-- 'cerebro_reposicion' (los de abajo son los de partida):
--   plazo_llegada_dias       14  desde que preparas el envío hasta que está vendible
--   cobertura_objetivo_dias  60  stock que debe quedar al llegar el envío
--   cobertura_max_dias       90  por encima no se manda
--   minimo_envio             10  envíos más pequeños no compensan
--   no_reponer               []  SKU que Juancho ha decidido no reponer
-- Ritmo = 60 % del de los últimos 30 días + 40 % del de 90 días (amortigua
-- picos). Si hay datos del año pasado, se ajusta por temporada: ritmo × (ventas
-- de los próximos 60+14 días del año pasado ÷ ventas de los 30 días previos
-- del año pasado), acotado entre 0,5 y 2.
-- Unidades = ritmo × (plazo + objetivo) − disponibles − entrantes.
create or replace function public.amz_reposicion_sku()
returns table(sku text, stock integer, entrantes integer, ritmo_dia numeric, factor_temporada numeric,
              dias_cobertura numeric, enviar integer, clase text, decision text, explicacion text)
language plpgsql stable security definer set search_path = '' as $$
declare p jsonb; v_plazo int; v_obj int; v_max int; v_min int; v_corte date; v_no jsonb;
begin
  p := coalesce((select valor::jsonb from public.amz_config where clave = 'cerebro_reposicion'), '{}'::jsonb);
  v_plazo := coalesce((p->>'plazo_llegada_dias')::int, 14);
  v_obj := coalesce((p->>'cobertura_objetivo_dias')::int, 60);
  v_max := coalesce((p->>'cobertura_max_dias')::int, 90);
  v_min := coalesce((p->>'minimo_envio')::int, 10);
  v_no := coalesce(p->'no_reponer', '[]'::jsonb);
  v_corte := (select max(dia) from public.amz_ventas_linea);
  return query
  with c as (select * from public.amz_cobertura_sku() c0 where c0.sku not like 'amzn.gr.%'),
  cl as (select k.sku, k.clase, k.contribucion_ud from public.amz_clasificar_skus(60) k),
  temp as (
    select l.sku,
      sum(case when l.dia between v_corte - 365 + 1 and v_corte - 365 + v_plazo + v_obj
               then case when l.tipo='venta' then l.unidades when l.tipo='reembolso' then -abs(l.unidades) else 0 end end) prox,
      sum(case when l.dia between v_corte - 365 - 29 and v_corte - 365
               then case when l.tipo='venta' then l.unidades when l.tipo='reembolso' then -abs(l.unidades) else 0 end end) prev
    from public.amz_ventas_linea l
    where l.pais = 'ES' and l.dia between v_corte - 365 - 29 and v_corte - 365 + v_plazo + v_obj
    group by l.sku
  ), r as (
    select c.sku, c.stock, c.entrantes,
      round(0.6 * greatest(c.ventas_30, 0) / 30.0 + 0.4 * greatest(c.ventas_90, 0) / 90.0, 3) ritmo_base,
      case when t.prev >= 10 and t.prox is not null
           then least(2, greatest(0.5, (t.prox::numeric / (v_plazo + v_obj)) / (t.prev::numeric / 30)))
           else 1 end ft,
      coalesce(cl.clase, 'sin_clasificar') clase,
      -- No se repone: decisión de Juancho, liquidar, o pierde dinero incluso antes de anuncios.
      case when v_no ? c.sku then 'decision'
           when cl.clase = 'liquidar' then 'liquidar'
           when cl.clase = 'dejar_de_reponer' and coalesce(cl.contribucion_ud, 0) <= 0 then 'pierde'
           end bloqueo
    from c left join temp t on t.sku = c.sku left join cl on cl.sku = c.sku
  ), x as (
    select r.*, round(r.ritmo_base * r.ft, 3) ritmo,
           ceil(r.ritmo_base * r.ft * (v_plazo + v_obj) - r.stock - r.entrantes)::int bruto
    from r
  )
  select x.sku, x.stock, x.entrantes, x.ritmo, round(x.ft, 2),
         case when x.ritmo > 0 then round((x.stock + x.entrantes) / x.ritmo, 0) end,
         case when x.bloqueo is not null or x.ritmo <= 0 then 0
              when (x.stock + x.entrantes) / x.ritmo >= v_max then 0
              when x.bruto < v_min then 0
              else x.bruto end,
         x.clase,
         case when x.bloqueo is not null then 'no_reponer'
              when x.ritmo <= 0 then 'sin_ventas'
              when x.bruto < v_min or (x.stock + x.entrantes) / x.ritmo >= v_max then 'esperar'
              when (x.stock + x.entrantes) / x.ritmo < 28 then 'urgente'
              else 'enviar' end,
         case when x.bloqueo = 'decision' then 'No se repone: lo decidiste tú (se termina lo que hay).'
              when x.bloqueo = 'liquidar' then 'No se repone: está para liquidar.'
              when x.bloqueo = 'pierde' then 'No se repone: pierde dinero en cada venta incluso sin anuncios.'
              when x.ritmo <= 0 then 'No vende: no se repone.'
              else format('Vende %s al día%s. Con %s en Amazon y %s en camino tienes para %s días. %s%s',
                          to_char(x.ritmo, 'FM990.00'),
                          case when x.ft <> 1 then format(' (×%s por cómo fue esta época el año pasado)', to_char(x.ft, 'FM0.00')) else '' end,
                          x.stock, x.entrantes, round((x.stock + x.entrantes) / x.ritmo, 0),
                          case when x.bruto >= v_min and (x.stock + x.entrantes) / x.ritmo < v_max
                               then format('Manda %s uds: así tendrás %s días cuando el envío esté vendible (tarda unos %s).', x.bruto, v_obj, v_plazo)
                               else 'No hace falta mandar nada todavía.' end,
                          case when x.clase = 'dejar_de_reponer' then ' Ojo: tras anuncios gana muy poco; repón lo justo mientras se arregla.' else '' end) end
  from x order by x.stock desc;
end; $$;

-- ---------------------------------------------------------------- nota de una decisión
-- Métricas: unidades_dia, contribucion_ud, tacos, acos, conversion.
-- Ventanas: N días antes (por defecto 28) y N después de la fecha de la
-- decisión; la ventana de después termina como muy tarde 7 días antes del
-- último dato (atribución). Temporada: si el mismo par de ventanas del año
-- anterior tiene muestra, lo esperado es antes × (después_año_pasado ÷
-- antes_año_pasado).
-- Muestra mínima (si no, 'no_concluyente' y sin nota):
--   unidades_dia / contribucion_ud  ≥ 10 uds en cada ventana
--   acos / tacos                    ≥ 30 clics en cada ventana (amz_publicidad_dia)
--   conversion                      necesita tráfico: hoy no hay → no_concluyente
-- Nota: cambio relativo frente a lo esperado (al revés en acos/tacos, donde
-- bajar es mejorar): ≥ +20 % → 2, ≥ +5 % → 1, entre −5 % y +5 % → 0,
-- ≤ −5 % → −1, ≤ −20 % → −2.
create or replace function public.amz__ventana_metrica(p_metrica text, p_sku text, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u bigint; c numeric; g numeric; vt numeric; clics bigint; ventas_pub numeric; d int := p_hasta - p_desde + 1;
begin
  if p_metrica in ('unidades_dia','contribucion_ud') then
    select sum(case when l.tipo='venta' then l.unidades when l.tipo='reembolso' then -abs(l.unidades) else 0 end),
           sum((l.ingreso + l.iva) / (1 + public.amz_iva_tasa(l.pais)) + l.comision + l.logistica + l.otros)
      into u, c
    from public.amz_ventas_linea l
    where l.sku = p_sku and l.dia between p_desde and p_hasta and l.tipo <> 'publicidad';
    u := coalesce(u, 0);
    if p_metrica = 'unidades_dia' then
      return jsonb_build_object('valor', round(u::numeric / d, 4), 'muestra', u, 'suficiente', u >= 10);
    end if;
    return jsonb_build_object('valor', case when u > 0 then round((c - u * public.amz_coste_unidad(p_sku)) / u, 4) end,
                              'muestra', u, 'suficiente', u >= 10 and public.amz_coste_unidad(p_sku) is not null);
  elsif p_metrica in ('acos','tacos') then
    select sum(p.gasto), sum(p.clics), sum(p.ventas) into g, clics, ventas_pub
    from public.amz_publicidad_dia p
    where p.dia between p_desde and p_hasta and (p_sku is null or p.sku = p_sku);
    clics := coalesce(clics, 0);
    if p_metrica = 'acos' then
      return jsonb_build_object('valor', round(g / nullif(ventas_pub, 0), 4), 'muestra', clics, 'suficiente', clics >= 30 and coalesce(ventas_pub,0) > 0);
    end if;
    select sum(l.ingreso + l.iva) into vt from public.amz_ventas_linea l
    where l.dia between p_desde and p_hasta and l.tipo in ('venta','reembolso') and (p_sku is null or l.sku = p_sku);
    return jsonb_build_object('valor', round(g / nullif(vt, 0), 4), 'muestra', clics, 'suficiente', clics >= 30 and coalesce(vt,0) > 0);
  end if;
  return jsonb_build_object('valor', null, 'muestra', 0, 'suficiente', false, 'motivo', 'métrica sin datos (falta tráfico)');
end; $$;

create or replace function public.amz_evaluar_decision(p_id bigint, p_guardar boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.amz_recomendaciones%rowtype; v_met text; v_w int; v_d0 date; v_corte date;
        a jsonb; b jsonb; ay jsonb; by_ jsonb; v_esp numeric; v_cambio numeric; v_nota smallint;
        v_res text; v_aplicada boolean; v_out jsonb; v_menor_mejor boolean;
begin
  select * into r from public.amz_recomendaciones where id = p_id;
  if not found then raise exception 'No existe la fila %', p_id; end if;
  v_met := coalesce(r.metrica, r.datos->>'metrica');
  v_w := coalesce((r.datos->>'ventana_dias')::int, 28);
  v_aplicada := r.estado = 'ejecutada' or (r.estado in ('aprobada','decidida') and r.datos ? 'aplicada_en');
  v_d0 := coalesce((r.datos->>'aplicada_en')::date, (coalesce(r.decidido_en, r.creada) at time zone 'Europe/Madrid')::date);
  v_corte := (select max(dia) from public.amz_ventas_linea);

  if not v_aplicada then
    v_res := 'no_aplicada';
  elsif v_met is null or v_met not in ('unidades_dia','contribucion_ud','tacos','acos','conversion') then
    v_res := 'no_concluyente'; v_out := jsonb_build_object('motivo', 'métrica no soportada: ' || coalesce(v_met, '(vacía)'));
  elsif v_d0 + v_w - 1 > v_corte - 7 then
    v_res := 'pendiente'; v_out := jsonb_build_object('motivo', format('la ventana de después acaba el %s y el último dato válido es del %s', v_d0 + v_w - 1, v_corte - 7));
  else
    a := public.amz__ventana_metrica(v_met, r.sku, v_d0 - v_w, v_d0 - 1);
    b := public.amz__ventana_metrica(v_met, r.sku, v_d0, v_d0 + v_w - 1);
    ay := public.amz__ventana_metrica(v_met, r.sku, v_d0 - 365 - v_w, v_d0 - 365 - 1);
    by_ := public.amz__ventana_metrica(v_met, r.sku, v_d0 - 365, v_d0 - 365 + v_w - 1);
    if not (a->>'suficiente')::boolean or not (b->>'suficiente')::boolean
       or (a->>'valor') is null or (b->>'valor') is null then
      v_res := 'no_concluyente';
      v_out := jsonb_build_object('motivo', coalesce(b->>'motivo', format('muestra insuficiente (antes %s, después %s)', a->>'muestra', b->>'muestra')));
    else
      v_esp := (a->>'valor')::numeric;
      if (ay->>'suficiente')::boolean and (by_->>'suficiente')::boolean and (ay->>'valor')::numeric > 0 then
        v_esp := v_esp * (by_->>'valor')::numeric / (ay->>'valor')::numeric;
      end if;
      v_menor_mejor := v_met in ('acos','tacos');
      if v_esp = 0 then
        v_cambio := case when (b->>'valor')::numeric > 0 then 1 when (b->>'valor')::numeric < 0 then -1 else 0 end;
      else
        v_cambio := ((b->>'valor')::numeric - v_esp) / abs(v_esp);
      end if;
      if v_menor_mejor then v_cambio := -v_cambio; end if;
      v_nota := case when v_cambio >= 0.20 then 2 when v_cambio >= 0.05 then 1
                     when v_cambio > -0.05 then 0 when v_cambio > -0.20 then -1 else -2 end;
      v_res := case when v_nota > 0 then 'mejoro' when v_nota < 0 then 'empeoro' else 'igual' end;
      v_out := jsonb_build_object('antes', a, 'despues', b, 'esperado', round(v_esp, 4),
                                  'temporada', jsonb_build_object('antes', ay, 'despues', by_),
                                  'cambio_relativo', round(v_cambio, 4));
    end if;
  end if;

  v_out := coalesce(v_out, '{}'::jsonb) || jsonb_build_object('id', p_id, 'metrica', v_met, 'resultado', v_res,
             'puntuacion', v_nota, 'ventana_dias', v_w, 'fecha_decision', v_d0);
  if p_guardar and v_res <> 'pendiente' then
    update public.amz_recomendaciones
       set resultado = v_res, puntuacion = v_nota, evaluada_en = now(),
           datos = coalesce(datos, '{}'::jsonb) || jsonb_build_object('evaluacion', v_out)
     where id = p_id;
  end if;
  return v_out;
end; $$;

-- Evalúa todas las filas con la ventana vencida que aún no tienen nota.
create or replace function public.amz_evaluar_pendientes()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; o jsonb := '[]'::jsonb;
begin
  for r in select id from public.amz_recomendaciones
           where evaluada_en is null and metrica is not null
             and coalesce(ventana_hasta, current_date) <= current_date
  loop
    o := o || jsonb_build_array(public.amz_evaluar_decision(r.id, true));
  end loop;
  return o;
end; $$;

-- ---------------------------------------------------------------- plazos
-- Una decisión de Juancho con plazo vencido pasa a 'caducada' con lo previsto
-- si no responde. La acción por defecto la ejecuta la pasada diaria; nunca es
-- gastar ni comprar.
create or replace function public.amz_aplicar_plazos_vencidos()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o jsonb;
begin
  with u as (
    update public.amz_recomendaciones
       set estado = 'caducada', decidido_en = now(),
           nota_decision = 'Plazo vencido sin respuesta. Se aplica lo previsto: ' || coalesce(si_no_responde, 'no hacer nada')
     where requiere_ok and estado in ('propuesta','alerta','decidida') and plazo is not null
       and plazo < (now() at time zone 'Europe/Madrid')::date
    returning id, accion, si_no_responde)
  select coalesce(jsonb_agg(to_jsonb(u)), '[]'::jsonb) into o from u;
  return o;
end; $$;

-- ---------------------------------------------------------------- fuentes fiables
create table if not exists public.amz_fuentes (
  dominio text primary key,
  nivel text not null check (nivel in ('oficial_amazon','oficial_ue','oficial_es','experto','agencia','herramienta','prensa')),
  nota text,
  creado timestamptz not null default now());
alter table public.amz_fuentes enable row level security;
insert into public.amz_fuentes (dominio, nivel, nota) values
  ('sellercentral.amazon.es','oficial_amazon','Seller Central España: tarifas, políticas, avisos'),
  ('sellercentral-europe.amazon.com','oficial_amazon','Seller Central Europa'),
  ('sell.amazon.com','oficial_amazon','Programas (Vine, Brand Registry)'),
  ('sell.amazon.es','oficial_amazon','Vender en Amazon España'),
  ('advertising.amazon.com','oficial_amazon','Amazon Ads y Ads API'),
  ('developer-docs.amazon.com','oficial_amazon','SP-API'),
  ('ec.europa.eu','oficial_ue','Comisión Europea'),
  ('eur-lex.europa.eu','oficial_ue','Legislación UE (PPWR, GPSR)'),
  ('boe.es','oficial_es','BOE'),
  ('agenciatributaria.es','oficial_es','AEAT'),
  ('miteco.gob.es','oficial_es','Envases, EPR'),
  ('helium10.com','herramienta','Helium 10 (Bradley Sutton, Kevin King)'),
  ('junglescout.com','herramienta','Jungle Scout'),
  ('datadive.tools','experto','DataDive (Brandon Young)'),
  ('myamazonguy.com','agencia','My Amazon Guy (Steven Pope)'),
  ('libertadvirtual.com','experto','Paco González / Libertad Virtual'),
  ('jordiob.com','experto','Jordi Ordóñez, SEO en Amazon'),
  ('btrmedia.com','agencia','Destaney Wishon'),
  ('triviumagency.com','agencia','Mina Elias, PPC')
on conflict (dominio) do nothing;

create or replace function public.amz_fuente_nivel(p_url text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select f.nivel from public.amz_fuentes f
                   where lower(p_url) like '%' || f.dominio || '%' order by length(f.dominio) desc limit 1),
                  'sin_contrastar');
$$;

-- ---------------------------------------------------------------- control del cerebro
insert into public.amz_config (clave, valor, actualizado) values
  ('cerebro_pausa', 'false', now()),
  ('cerebro_modo', '{"ppc":"sombra","precios":"apagado","inventario":"informa"}', now()),
  ('cerebro_objetivo_mes', '500', now()),
  ('cerebro_reposicion', '{"plazo_llegada_dias":14,"cobertura_objetivo_dias":60,"cobertura_max_dias":90,"minimo_envio":10,"no_reponer":["FBA0102"]}', now())
on conflict (clave) do nothing;

-- ---------------------------------------------------------------- panel (solo titular)
create or replace function public.amz_panel_cerebro_pausa(p_pausa boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.amz_exigir_titular();
  insert into public.amz_config (clave, valor, actualizado) values ('cerebro_pausa', p_pausa::text, now())
  on conflict (clave) do update set valor = excluded.valor, actualizado = now();
  insert into public.amz_recomendaciones (modulo, cerebro, accion, motivo, confianza, estado, requiere_ok, explicacion)
  values ('cerebro', 'operativo', case when p_pausa then 'Cerebro en pausa' else 'Cerebro reanudado' end,
          'Desde el Hub', 'alta', 'informe', false,
          case when p_pausa then 'Has pausado el cerebro: no aplica cambios ni decide nada hasta que lo reanudes. Sigue leyendo datos e informando.'
               else 'Has reanudado el cerebro: vuelve a trabajar con sus límites.' end);
  return jsonb_build_object('pausa', p_pausa);
end; $$;

create or replace function public.amz_panel_cerebro_modo(p_mano text, p_modo text, p_confirmacion text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m jsonb;
begin
  perform public.amz_exigir_titular();
  if p_mano not in ('ppc','precios','inventario') then raise exception 'Mano no válida: %', p_mano; end if;
  if p_modo not in ('apagado','sombra','informa','activo') then raise exception 'Modo no válido: %', p_modo; end if;
  if p_modo = 'activo' and coalesce(upper(trim(p_confirmacion)), '') <> 'ACTIVAR' then
    raise exception 'Para pasar a activo escribe ACTIVAR';
  end if;
  m := coalesce((select valor::jsonb from public.amz_config where clave = 'cerebro_modo'), '{}'::jsonb)
       || jsonb_build_object(p_mano, p_modo);
  insert into public.amz_config (clave, valor, actualizado) values ('cerebro_modo', m::text, now())
  on conflict (clave) do update set valor = excluded.valor, actualizado = now();
  insert into public.amz_recomendaciones (modulo, cerebro, accion, motivo, confianza, estado, requiere_ok, explicacion)
  values ('cerebro', 'operativo', format('Mano %s en modo %s', p_mano, p_modo), 'Desde el Hub', 'alta', 'informe', false,
          format('Has puesto la mano de %s en modo «%s».', p_mano, p_modo));
  return m;
end; $$;

-- Exportaciones de mercado (Product Opportunity Explorer, Keepa, Helium 10).
-- Máximo 3 MB. Se rechazan ficheros con columnas de compradores.
create or replace function public.amz_panel_subir_documento(p_fuente text, p_nombre text, p_texto text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clave text; v_cab text;
begin
  perform public.amz_exigir_titular();
  if p_fuente not in ('poe','keepa','helium10','junglescout','otra') then raise exception 'Fuente no válida: %', p_fuente; end if;
  if p_texto is null or length(p_texto) = 0 then raise exception 'El fichero está vacío'; end if;
  if octet_length(p_texto) > 3 * 1024 * 1024 then raise exception 'El fichero pasa de 3 MB'; end if;
  v_cab := lower(split_part(p_texto, E'\n', 1));
  if v_cab ~ '(buyer|comprador|ship-address|ship-postal|postal-code|codigo postal|código postal|email|e-mail|recipient|destinatario|phone|teléfono|telefono)' then
    raise exception 'El fichero parece traer datos de compradores; no se guarda';
  end if;
  v_clave := format('mercado/%s/%s/%s', p_fuente, to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD'),
                    regexp_replace(coalesce(nullif(trim(p_nombre), ''), 'exportacion.csv'), '[^A-Za-z0-9._-]+', '_', 'g'));
  insert into public.amz_documentos (clave, texto, meta, huella, bytes)
  values (v_clave, p_texto, jsonb_build_object('fuente', p_fuente, 'nombre', p_nombre, 'subido', 'Hub'),
          encode(sha256(convert_to(p_texto, 'UTF8')), 'hex'), octet_length(p_texto))
  on conflict (clave) do update set texto = excluded.texto, meta = excluded.meta, huella = excluded.huella,
       bytes = excluded.bytes, creado = now();
  return jsonb_build_object('clave', v_clave, 'bytes', octet_length(p_texto));
end; $$;

create or replace function public.amz_panel_cerebro()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  perform public.amz_exigir_titular();
  return jsonb_build_object(
    'esperan', coalesce((select jsonb_agg(to_jsonb(r) order by r.plazo nulls last, r.id desc) from (
        select id, creada, cerebro, modulo, sku, accion, explicacion, motivo, impacto_eur_mes, confianza, estado, datos,
               plazo, si_no_responde
        from public.amz_recomendaciones where requiere_ok and estado in ('propuesta','decidida','alerta')
        order by id desc limit 50) r), '[]'::jsonb),
    'hecho', coalesce((select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select id, creada, cerebro, modulo, sku, accion, explicacion, estado, metrica, valor_antes, ventana_hasta,
               resultado, puntuacion, evaluada_en, impacto_eur_mes, confianza
        from public.amz_recomendaciones where cerebro is not null and not requiere_ok
        order by id desc limit 80) r), '[]'::jsonb),
    'progreso', coalesce((select jsonb_agg(to_jsonb(p) order by p.mes desc) from public.amz_cerebro_progreso p), '[]'::jsonb),
    'aprendizajes', coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc) from (
        select id, creado, cerebro, area, aprendizaje, evidencia, aplica_a, veces_confirmado
        from public.amz_aprendizajes where vigente order by id desc limit 40) a), '[]'::jsonb),
    'jugadas', coalesce((select jsonb_object_agg(validacion, n) from (
        select validacion, count(*) n from public.amz_playbook where vigente group by validacion) j), '{}'::jsonb),
    'control', jsonb_build_object(
        'pausa', coalesce((select valor from public.amz_config where clave = 'cerebro_pausa'), 'false') = 'true',
        'modo', coalesce((select valor::jsonb from public.amz_config where clave = 'cerebro_modo'), '{}'::jsonb)),
    'cartera', public.amz_brecha_cartera(),
    'meses', coalesce((select jsonb_agg(to_jsonb(c) order by c.mes desc)
                       from public.amz_contribucion_mes((date_trunc('month', v_hoy) - interval '5 months')::date) c), '[]'::jsonb),
    'productos', coalesce((select jsonb_agg(to_jsonb(k)) from public.amz_clasificar_skus(60) k
                           where k.unidades > 0 or coalesce(k.stock, 0) > 0), '[]'::jsonb),
    'reposicion', coalesce((select jsonb_agg(to_jsonb(x)) from public.amz_reposicion_sku() x
                            where x.stock > 0 or x.ritmo_dia > 0), '[]'::jsonb),
    'mercado', coalesce((select jsonb_agg(jsonb_build_object('clave', d.clave, 'bytes', d.bytes, 'creado', d.creado) order by d.creado desc)
                         from (select clave, bytes, creado from public.amz_documentos where clave like 'mercado/%'
                               order by creado desc limit 20) d), '[]'::jsonb));
end; $$;

-- ---------------------------------------------------------------- permisos
do $$
declare f text;
begin
  foreach f in array array[
    'amz_iva_tasa(text)','amz_contribucion_mes(date,date)','amz_cobertura_sku()','amz_tacos_producto(date,date)',
    'amz_clasificar_skus(integer)','amz_brecha_cartera()','amz_reposicion_sku()',
    'amz__ventana_metrica(text,text,date,date)','amz_evaluar_decision(bigint,boolean)','amz_evaluar_pendientes()',
    'amz_aplicar_plazos_vencidos()','amz_fuente_nivel(text)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'amz_panel_cerebro()','amz_panel_cerebro_pausa(boolean)','amz_panel_cerebro_modo(text,text,text)',
    'amz_panel_subir_documento(text,text,text)','amz_panel_cobertura()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on public.amz_fuentes from anon, authenticated;

-- ---------------------------------------------------------------- tareas sin depender de una sola ejecución
-- Plazos vencidos y notas pendientes, cada mañana a las 06:55 UTC, aunque la
-- tarea de Claude falle ese día.
select cron.schedule('amz-cerebro-plazos-notas', '55 6 * * *', $c$
  select public.amz_aplicar_plazos_vencidos();
  select public.amz_evaluar_pendientes();
$c$);
