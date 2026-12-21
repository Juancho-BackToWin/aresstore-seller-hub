-- 018 · Señal de margen: subir precio cuando un producto empieza a venderse bien
-- (En Supabase quedó registrada como 016_senal_margen y 016b_senal_margen_pendientes: se aplicó antes de ver que 016 y 017 ya existían.)
--
-- Juancho, 21-dic: «si ves que FBA0500 se empieza a vender bien, optimiza el
-- margen… pero no te lo tengo que decir yo: lo debe hacer el cerebro
-- continuamente». Vale para todos los productos, no solo para los paños.
--
-- QUÉ HACE. Para cada SKU vivo que no está en liquidación compara el ritmo de
-- los últimos 14 días con el de los últimos 60. Si se acelera, propone subir el
-- precio al siguiente escalón .49/.99 que suba al menos un 3 %, nunca más del
-- 10 % (límite semanal de CEREBRO-SELLER §6).
--
-- REGLA (umbral de partida, recalibrable con datos de la cuenta):
--   muestra    ≥ 6 uds en 14 días
--   aceleración = (uds 14 d / 14) / (uds 60 d / 60) ≥ 1,30
--   sin otro cambio de precio de ese SKU en los últimos 7 días
--   → 'subir_precio'. Si acelera pero cambió hace < 7 días → 'esperar'.
-- Aritmética a mano (FBA0500, 21-dic): 13 uds en 14 d y 31 en 60 d →
--   0,929 / 0,517 = 1,80 ≥ 1,30 → subir. PVP 17,99 × 1,03 = 18,53 → siguiente
--   escalón 18,99 (+5,6 %, ≤ 10 %).
-- QUÉ NO HACE. No aplica el precio: sin el permiso de Precios de la SP-API se
-- cambia a mano en Seller Central. Tampoco decide si salió bien: eso lo mide
-- amz_evaluar_decision (contribución por unidad y unidades al día); si la
-- contribución total (unidades × contribución por unidad) baja, se revierte.

create or replace function public.amz_escalon_precio(p_pvp numeric, p_min_pct numeric default 0.03, p_max_pct numeric default 0.10)
returns numeric language sql immutable as $$
  select case when c <= round(p_pvp * (1 + p_max_pct), 2) then c end
  from (select min(x) c from (
          select floor(p_pvp) + k + e x
          from generate_series(0, 20) k, (values (0.49), (0.99)) v(e)) t
        where x >= p_pvp * (1 + p_min_pct)) s;
$$;

create or replace function public.amz_senal_margen(p_hoy date default (now() at time zone 'Europe/Madrid')::date)
returns table (sku text, uds_14 bigint, uds_60 bigint, aceleracion numeric, pvp numeric, precio_nuevo numeric,
               neto_pct numeric, accion text, explicacion text)
language sql stable security definer set search_path = '' as $$
  with cfg as (select valor::jsonb -> 'productos' p from public.amz_config where clave = 'ppc_productos'),
  v as (
    select l.sku,
           coalesce(sum(l.unidades) filter (where l.dia > p_hoy - 14), 0)::bigint u14,
           coalesce(sum(l.unidades) filter (where l.dia > p_hoy - 60), 0)::bigint u60
      from public.amz_ventas_linea l
     where l.pais = 'ES' and l.tipo = 'venta' and l.dia > p_hoy - 60 and l.dia <= p_hoy
     group by l.sku),
  k as (select c.sku, c.neto_pct, c.clase from public.amz_clasificar_skus(60) c),
  ult as (select r.sku, max(r.creada) cambio from public.amz_recomendaciones r
           where r.modulo in ('precios','cerebro_precio') and r.estado in ('ejecutada','aprobada','decidida')
           group by r.sku),
  b as (
    select v.sku, v.u14, v.u60,
           round((v.u14 / 14.0) / nullif(v.u60 / 60.0, 0), 2) acel,
           ((select p from cfg) -> v.sku ->> 'pvp')::numeric pvp,
           coalesce(((select p from cfg) -> v.sku ->> 'liquidacion')::boolean, false) liq,
           k.neto_pct, k.clase, ult.cambio
      from v left join k on k.sku = v.sku left join ult on ult.sku = v.sku)
  select b.sku, b.u14, b.u60, b.acel, b.pvp, public.amz_escalon_precio(b.pvp), b.neto_pct,
    case when b.liq or b.clase = 'liquidar' or b.pvp is null then 'nada'
         when b.u14 < 6 or coalesce(b.acel, 0) < 1.30 then 'nada'
         when b.cambio > now() - interval '7 days' then 'esperar'
         when public.amz_escalon_precio(b.pvp) is null then 'nada'
         else 'subir_precio' end,
    case when b.liq or b.clase = 'liquidar' then 'En liquidación: el precio lo manda el plan de liquidación.'
         when b.pvp is null then 'Sin precio de venta en la configuración.'
         when b.u14 < 6 then 'Pocas ventas para saber si se acelera (' || b.u14 || ' en 14 días).'
         when coalesce(b.acel, 0) < 1.30 then 'Vende a su ritmo normal (×' || coalesce(b.acel, 0) || ').'
         when b.cambio > now() - interval '7 days' then 'Se acelera (×' || b.acel || '), pero su precio cambió hace menos de 7 días: se espera a medir.'
         else 'Vende ×' || b.acel || ' más rápido que su media de 60 días (' || b.u14 || ' uds en 14 días): hay margen para subir de '
              || to_char(b.pvp, 'FM990.00') || ' a ' || to_char(public.amz_escalon_precio(b.pvp), 'FM990.00') || ' €.' end
  from b order by b.acel desc nulls last;
$$;

revoke all on function public.amz_senal_margen(date) from public, anon, authenticated;
grant execute on function public.amz_senal_margen(date) to service_role;

-- 018b (21-dic) · Un cambio de precio ya DECIDIDO y aún sin aplicar también
-- cuenta: el 21-dic FBA0103 salía «subir_precio» a 15,49 € con el plan B
-- (15,74 €, fila 237) pendiente para el 22-dic, y se habrían pisado dos subidas.
-- Ahora cuenta toda fila del SKU que hable de precio en estado decidida o
-- propuesta, y las ejecutadas o aprobadas de los últimos 7 días → 'esperar'.
do $$
declare f text := pg_get_functiondef('public.amz_senal_margen(date)'::regprocedure);
begin
  f := replace(f,
    $a$where r.modulo in ('precios','cerebro_precio') and r.estado in ('ejecutada','aprobada','decidida')$a$,
    $a$where (r.modulo in ('precios','cerebro_precio') or r.accion ilike '%precio%' or r.explicacion ilike '%precio%')
             and r.sku is not null
             and (r.estado in ('decidida','propuesta') or (r.estado in ('ejecutada','aprobada') and r.creada > now() - interval '7 days'))$a$);
  f := replace(f, $b$when b.cambio > now() - interval '7 days' then 'esperar'$b$, $b$when b.cambio is not null then 'esperar'$b$);
  f := replace(f, $c$when b.cambio > now() - interval '7 days' then 'Se acelera$c$, $c$when b.cambio is not null then 'Se acelera$c$);
  f := replace(f, $d$pero su precio cambió hace menos de 7 días: se espera a medir.$d$, $d$pero ya hay un cambio de precio pendiente o de hace menos de 7 días: se espera a medir.$d$);
  execute f;
end $$;
-- Comprobado el 21-dic: FBA0500 17,99 → 18,99 (×1,80), FBA0111 y FBA0120
-- 11,99 → 12,49, FBA0103 'esperar' (plan B pendiente). Escalones a mano:
-- 17,99 → 18,99; 11,99 → 12,49; 9,70 → 10,49 (9,99 no llega al +3 %).
