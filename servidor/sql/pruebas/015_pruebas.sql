-- Pruebas de 015 (semáforo de salud del cerebro). Datos sintéticos.
-- Corren dentro de un bloque que termina con una excepción a propósito: todo lo
-- insertado se deshace y el mensaje trae el resultado. Debe terminar con
-- «PRUEBAS_015_OK …». Cualquier otro mensaje es un fallo.
--
-- A · amz_salud_color (pura), «ahora» = 20-dic 20:00 Madrid, frecuencia 24 h:
--   A1 última hace 10 h            → 10 ≤ 24+6           → verde
--   A2 última hace 31 h            → 30 < 31 ≤ 2·24+6=54  → amarillo
--   A3 última hace 60 h            → 60 > 54              → rojo
--   A4 igual que A3 sin poder rojo → amarillo
--   A5 nunca, primera dentro de 1 día → aún no le toca     → gris
--   A6 nunca, primera hace 10 h    → 6 ≤ 10 < 48          → amarillo
--   A7 nunca, primera hace 3 días  → ≥ 48 h               → rojo
--   Borde: A8 última hace exactamente 30 h → verde (≤ 30). LA TRAMPA: con «<»
--   en vez de «≤» saldría amarillo un día normal en que la pasada se retrasa.
--
-- B · amz_cerebro_salud sobre la base real, con latidos sintéticos y un
--     «ahora» desplazado (no toca datos reales, todo se deshace):
--   B1 latido diario hace 2 h, ahora = hoy  → señal diaria verde
--   B2 mismo latido, ahora = +3 días (74 h) → diaria ROJO y color general ROJO
--      (la diaria es crítica). Es exactamente el caso «el cerebro no funciona».
--   B3 latido diario con estado 'error' hace 1 h → diaria amarillo, no verde.
--      LA TRAMPA: si el estado del latido no se mirase, un cerebro que corre y
--      falla saldría verde.
--   B4 cerebro_pausa = true → aparece la señal «pausa» en amarillo.
do $$
declare a timestamptz := timestamptz '2026-12-20 20:00 Europe/Madrid'; v jsonb; c text; e text := '';
begin
  -- A
  if public.amz_salud_color(a - interval '10 h', 24, a - interval '30 d', a) <> 'verde'    then e := e || ' A1'; end if;
  if public.amz_salud_color(a - interval '31 h', 24, a - interval '30 d', a) <> 'amarillo' then e := e || ' A2'; end if;
  if public.amz_salud_color(a - interval '60 h', 24, a - interval '30 d', a) <> 'rojo'     then e := e || ' A3'; end if;
  if public.amz_salud_color(a - interval '60 h', 24, a - interval '30 d', a, false) <> 'amarillo' then e := e || ' A4'; end if;
  if public.amz_salud_color(null, 168, a + interval '1 d', a) <> 'gris'     then e := e || ' A5'; end if;
  if public.amz_salud_color(null, 168, a - interval '10 h', a) <> 'amarillo' then e := e || ' A6'; end if;
  if public.amz_salud_color(null, 168, a - interval '3 d', a) <> 'rojo'     then e := e || ' A7'; end if;
  if public.amz_salud_color(a - interval '30 h', 24, a - interval '30 d', a) <> 'verde'    then e := e || ' A8'; end if;

  -- B
  insert into public.amz_latidos (tarea, cuando, estado) values ('diaria', now() - interval '2 hours', 'ok');
  v := public.amz_cerebro_salud(now());
  select x->>'color' into c from jsonb_array_elements(v->'senales') x where x->>'clave' = 'diaria';
  if c <> 'verde' then e := e || ' B1(' || c || ')'; end if;

  v := public.amz_cerebro_salud(now() + interval '3 days');
  select x->>'color' into c from jsonb_array_elements(v->'senales') x where x->>'clave' = 'diaria';
  if c <> 'rojo' then e := e || ' B2a(' || c || ')'; end if;
  if v->>'color' <> 'rojo' then e := e || ' B2b(' || (v->>'color') || ')'; end if;

  insert into public.amz_latidos (tarea, cuando, estado, nota) values ('diaria', now() - interval '1 hour', 'error', 'prueba');
  v := public.amz_cerebro_salud(now());
  select x->>'color' into c from jsonb_array_elements(v->'senales') x where x->>'clave' = 'diaria';
  if c <> 'amarillo' then e := e || ' B3(' || c || ')'; end if;

  update public.amz_config set valor = 'true' where clave = 'cerebro_pausa';
  v := public.amz_cerebro_salud(now());
  if not exists (select 1 from jsonb_array_elements(v->'senales') x where x->>'clave' = 'pausa' and x->>'color' = 'amarillo')
    then e := e || ' B4'; end if;

  if e = '' then raise exception 'PRUEBAS_015_OK (12 comprobaciones)';
  else raise exception 'PRUEBAS_015_FALLO:%', e; end if;
end $$;
