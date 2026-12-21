-- Pruebas de 016 (fila «(total)» de amz_tacos_producto). Datos 100 % sintéticos (SKU ZZ…, año 2099).
-- El bloque termina con una excepción a propósito: todo lo insertado se deshace.
-- Debe terminar con «PRUEBAS_016_OK …». Cualquier otro mensaje es un fallo.
--
-- Aritmética a mano:
--  T1 semana con gasto diario y SIN factura de anuncios (el caso del 14-20 dic, fila 239):
--     ventas ZZT9: 100 + 21 de IVA = 121 € con IVA.
--     gasto diario: 10 € en ZZT9 + 2 € sin SKU = 12 €.
--     Esperado: total 12,00 € y TACOS 12 / 121 = 0,0992.
--     SIN el arreglo (versión 012) el total salía de las facturas: 0,00 €. La prueba lo comprueba también.
--  T2 semana SIN gasto diario y con factura (como noviembre):
--     factura «otros» −8 → gasto = −(−8) = 8,00 €. Ventas 121 → TACOS 8 / 121 = 0,0661.
do $$
declare
  e text := '';
  t record;
begin
  insert into public.amz_documentos (clave, texto, meta, huella, bytes) values ('prueba', '', '{}', 'x', 0);
  insert into public.amz_ventas_linea (dia, sku, pais, tipo, unidades, ingreso, iva, comision, logistica, otros, divisa, ref_linea, documento) values
    ('2099-01-03', 'ZZT9', 'ES', 'venta', 1, 100, 21, 0, 0, 0, 'EUR', 'zz16a', 'prueba'),
    ('2099-02-03', 'ZZT9', 'ES', 'venta', 1, 100, 21, 0, 0, 0, 'EUR', 'zz16b', 'prueba'),
    ('2099-02-04', '(cuenta)', 'ES', 'publicidad', 0, 0, 0, 0, 0, -8, 'EUR', 'zz16c', 'prueba');
  insert into public.amz_publicidad_dia (dia, pais, campana, sku, impresiones, clics, gasto, ventas, pedidos, divisa, documento) values
    ('2099-01-03', 'ES', 'zz', 'ZZT9', 100, 10, 10, 121, 1, 'EUR', 'prueba'),
    ('2099-01-04', 'ES', 'zz', null,   100, 5,  2,  0,   0, 'EUR', 'prueba');

  select * into t from public.amz_tacos_producto('2099-01-01', '2099-01-07') where sku = '(total)';
  if t.gasto_publicidad <> 12.00 or t.tacos <> 0.0992 then e := e || format(' T1:%s %s', t.gasto_publicidad, t.tacos); end if;
  -- T1 en la otra dirección: las facturas de esa semana suman 0, que es lo que daba la versión 012.
  if exists (select 1 from public.amz_ventas_linea where dia between '2099-01-01' and '2099-01-07' and tipo = 'publicidad') then e := e || ' T1b'; end if;

  select * into t from public.amz_tacos_producto('2099-02-01', '2099-02-07') where sku = '(total)';
  if t.gasto_publicidad <> 8.00 or t.tacos <> 0.0661 then e := e || format(' T2:%s %s', t.gasto_publicidad, t.tacos); end if;

  if e = '' then raise exception 'PRUEBAS_016_OK T1 T2'; end if;
  raise exception 'PRUEBAS_016_FALLO%', e;
end $$;
