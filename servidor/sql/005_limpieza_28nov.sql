-- 005 · Limpieza del 28-nov-2026 (OK de Juancho, 16:01). Aplicada como
-- amz_005_borrar_copia_agregado_20261125 y amz_006_cerrar_ayudantes_titular.
--
-- 1 · La copia del agregado anterior a la PR #23 se guardó antes en
--     amz_documentos ('copias/amz_ventas_agregado_copia_20261125': 442 filas,
--     3.128 uds, 37.989,03 € de ingreso; comprobada al leerla) y después se borró.
drop table if exists public.amz_ventas_agregado_copia_20261125;

-- 2 · Las dos comprobaciones del titular solo las usan por dentro las funciones
--     amz_panel_*; no tienen por qué poder llamarse desde la API.
revoke execute on function public.amz_es_titular() from authenticated;
revoke execute on function public.amz_exigir_titular() from authenticated;
