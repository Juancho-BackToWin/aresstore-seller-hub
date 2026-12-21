-- 016 · amz_tacos_producto: la fila (total) usa el gasto diario (amz_publicidad_dia) cuando cubre la ventana,
-- igual que las filas por producto. Antes usaba las facturas de anuncios de Finanzas, que Amazon cobra en bloques:
-- 14-20 dic sin factura => total 0,00 € «medido» (bandeja, fila 239). Tras el arreglo: 42,51 € (suma de amz_publicidad_dia).
-- Sin gasto diario que cubra la ventana (p. ej. noviembre; datos desde el 6-dic) sigue usando las facturas: nov = 215,69 €.
-- Aplicada en producción el 21-dic-2026. Pruebas: servidor/sql/pruebas/016_pruebas.sql (vista fallar sin el arreglo: 0,00 frente a 12,00).
CREATE OR REPLACE FUNCTION public.amz_tacos_producto(p_desde date, p_hasta date)
 RETURNS TABLE(sku text, ventas_con_iva numeric, gasto_publicidad numeric, tacos numeric, fuente text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  ), pdt as (
    select sum(p.gasto) g from public.amz_publicidad_dia p where p.dia between p_desde and p_hasta
  ), hay_pd as (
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
  select '(total)', round((select b from tot), 2),
         round(case when (select x from hay_pd) then coalesce((select g from pdt), 0) else coalesce((select g from pubc), 0) end, 2),
         round(case when (select x from hay_pd) then coalesce((select g from pdt), 0) else coalesce((select g from pubc), 0) end
               / nullif((select b from tot), 0), 4),
         'medido'
$function$;
