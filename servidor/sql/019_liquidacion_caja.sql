-- 019 · Liquidación juzgada por la caja que se recupera, no por el coste (21-dic-2026)
--
-- Juancho, 21-dic: «que lo haga ya y lo dejamos ajustado desde ya, que es
-- cuando hay compras». Con los costes de las FBASPB (4,73 €) la clasificación
-- decía «−75 %, no reponer», que no sirve para decidir una liquidación: ese
-- dinero ya está gastado. Lo que importa es cuánto entra en caja por unidad
-- después de Amazon y de los anuncios, y cuánto tarda en salir el stock.
--
-- amz_liquidacion_caja(p_dias) · para cada SKU marcado en liquidación
-- (amz_config.ppc_productos.<sku>.liquidacion = true):
--   recupero_ud = (ventas sin IVA + comisión + logística + otros − anuncios) / uds
--                 en los últimos p_dias. Medido. El coste NO se resta.
--   meses_stock = stock / (uds del periodo / meses del periodo)
--   decisión:
--     recupero_ud ≤ 0                      → 'retirar'  (cada venta saca dinero:
--                                             retirar o donar; lo decide Juancho)
--     sin ventas y con stock               → 'bajar'    un escalón
--     meses_stock > 6                       → 'bajar'    un escalón
--     si no                                 → 'mantener' (sale a buen ritmo)
--   El escalón de bajada: el mayor x,49/x,99 entre −3 % y −10 % del PVP. Su
--   recupero se ESTIMA restando la bajada sin IVA menos la comisión del 15 %.
--   Si el recupero estimado baja de 0,50 €/ud, no se baja: 'mantener'.
-- Aritmética a mano (escalón): 7,49 → mayor x,49/x,99 en [6,74 ; 7,27] → 6,99.
--   Bajada sin IVA = (7,49 − 6,99) / 1,21 = 0,413; menos comisión 15 % → 0,351 €/ud.
--
-- Y amz_clasificar_skus pasa a clasificar los SKU en liquidación como
-- 'liquidar' con su recupero en el motivo, en vez de «−75 %, no reponer».

create or replace function public.amz_en_liquidacion(p_sku text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select ((valor::jsonb -> 'productos' -> p_sku ->> 'liquidacion'))::boolean
                     from public.amz_config where clave = 'ppc_productos'), false);
$$;

create or replace function public.amz_escalon_bajada(p_pvp numeric, p_min_pct numeric default 0.03, p_max_pct numeric default 0.10)
returns numeric language sql immutable as $$
  select case when c >= round(p_pvp * (1 - p_max_pct), 2) then c end
  from (select max(x) c from (
          select floor(p_pvp) - k + e x
          from generate_series(0, 20) k, (values (0.49), (0.99)) v(e)) t
        where x <= p_pvp * (1 - p_min_pct) and x > 0) s;
$$;

create or replace function public.amz_liquidacion_caja(p_dias integer default 60)
returns table (sku text, pvp numeric, stock integer, uds bigint, recupero_ud numeric, meses_stock numeric,
               precio_nuevo numeric, recupero_nuevo_estimado numeric, decision text, explicacion text)
language plpgsql stable security definer set search_path = '' as $$
declare v_hasta date := (select max(dia) from public.amz_ventas_linea); v_desde date;
begin
  v_desde := v_hasta - p_dias + 1;
  return query
  with liq as (
    select e.key s, (e.value ->> 'pvp')::numeric p
      from public.amz_config c, jsonb_each(c.valor::jsonb -> 'productos') e
     where c.clave = 'ppc_productos' and coalesce((e.value ->> 'liquidacion')::boolean, false)),
  v as (
    select l.sku s,
           sum(case when l.tipo = 'venta' then l.unidades when l.tipo = 'reembolso' then -abs(l.unidades) else 0 end)::bigint u,
           sum((l.ingreso + l.iva) / (1 + public.amz_iva_tasa(l.pais)) + l.comision + l.logistica + l.otros) caja
      from public.amz_ventas_linea l
     where l.dia between v_desde and v_hasta and l.pais = 'ES' and l.tipo in ('venta','reembolso')
     group by l.sku),
  t as (select * from public.amz_tacos_producto(v_desde, v_hasta)),
  cob as (select * from public.amz_cobertura_sku()),
  b as (
    select liq.s, liq.p, coalesce(cob.stock, 0) st, coalesce(v.u, 0) u,
           round((coalesce(v.caja, 0) - coalesce(t.gasto_publicidad, 0)) / nullif(v.u, 0), 2) r,
           round(coalesce(cob.stock, 0) / nullif(coalesce(v.u, 0) / (p_dias / 30.0), 0), 1) m,
           public.amz_escalon_bajada(liq.p) pn
      from liq left join v on v.s = liq.s left join t on t.sku = liq.s left join cob on cob.sku = liq.s),
  d as (
    select b.*, round(b.r - (b.p - b.pn) / 1.21 * 0.85, 2) rn,
      case when b.st <= 0 then 'agotado'
           when b.u > 0 and b.r <= 0 then 'retirar'
           when b.pn is null then 'mantener'
           when b.u <= 0 then 'bajar'
           when b.m > 6 and (b.r - (b.p - b.pn) / 1.21 * 0.85) >= 0.50 then 'bajar'
           else 'mantener' end dec
      from b)
  select d.s, d.p, d.st, d.u, d.r, d.m,
         case when d.dec = 'bajar' then d.pn end,
         case when d.dec = 'bajar' then d.rn end,
         d.dec,
         case d.dec
           when 'agotado' then 'Sin stock en Amazon.'
           when 'retirar' then format('Cada venta te deja %s €/ud después de Amazon y anuncios: vender saca dinero. Retirar o donar lo que queda (%s uds) lo decides tú.', d.r, d.st)
           when 'bajar' then case when d.u <= 0
                then format('%s uds en Amazon y ninguna venta en %s días: bajar de %s a %s € para que salgan (precio estimado; sin ventas no se sabe cuánto recupera).', d.st, p_dias, to_char(d.p,'FM990.00'), to_char(d.pn,'FM990.00'))
                else format('Recuperas %s €/ud, pero al ritmo actual el stock (%s uds) tarda %s meses: bajar de %s a %s € (recuperarías unos %s €/ud, estimado).', d.r, d.st, d.m, to_char(d.p,'FM990.00'), to_char(d.pn,'FM990.00'), d.rn) end
           else format('Recuperas %s €/ud y el stock (%s uds) sale en %s meses: se mantiene el precio.', coalesce(d.r::text,'—'), d.st, coalesce(d.m::text,'—'))
         end
    from d order by d.dec, d.s;
end $$;

revoke all on function public.amz_liquidacion_caja(integer) from public, anon, authenticated;
grant execute on function public.amz_liquidacion_caja(integer) to service_role;

-- 019b (21-dic) · En liquidación, SOLO los anuncios medidos del propio SKU.
-- Con amz_tacos_producto, mientras amz_publicidad_dia no cubre 60 días, todo el
-- gasto de la cuenta se reparte por ventas: FBASPB0110 recibía 6,30 € sin tener
-- un solo anuncio (medido: 0 €) y salía «retirar, cada venta saca dinero»,
-- cuando en realidad recupera 4,16 €/ud. Número creíble y falso.
do $$
declare f text := pg_get_functiondef('public.amz_liquidacion_caja(integer)'::regprocedure);
begin
  f := replace(f, 't as (select * from public.amz_tacos_producto(v_desde, v_hasta)),',
    't as (select p.sku, sum(p.gasto) gasto_publicidad from public.amz_publicidad_dia p
           where p.dia between v_desde and v_hasta and p.sku is not null group by p.sku),');
  execute f;
end $$;

-- 019c (21-dic) · amz_clasificar_skus: los SKU en liquidación salen 'liquidar'
-- con la explicación de caja, no «−75 %, no reponer».
do $$
declare f text := pg_get_functiondef('public.amz_clasificar_skus(integer)'::regprocedure);
begin
  f := replace(f, $a$case when f.cu is null then 'sin_coste'$a$,
                  $a$case when public.amz_en_liquidacion(f.s) then 'liquidar'
              when f.cu is null then 'sin_coste'$a$);
  f := replace(f, $b$case when f.cu is null then 'Falta el coste de producto$b$,
                  $b$case when public.amz_en_liquidacion(f.s) then coalesce(
                     (select 'En liquidación (se juzga por la caja, no por el coste). ' || lc.explicacion
                        from public.amz_liquidacion_caja(p_dias) lc where lc.sku = f.s),
                     'En liquidación (se juzga por la caja, no por el coste).')
              when f.cu is null then 'Falta el coste de producto$b$);
  execute f;
end $$;
-- Resultado real 21-dic: bajar a 6,99 FBANS0105 (sin ventas), FBASPB0108
-- (1,05 €/ud, 11 meses de stock) y FBASPB0110 (4,16 €/ud, 26 meses); mantener
-- FBASPB0105 (0,61 €/ud: bajar la dejaría en 0,26), FBASPB0107, FBA0126, FBA0127.
