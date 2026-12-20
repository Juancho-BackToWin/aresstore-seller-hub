-- 014 · Foto semanal de la competencia (20-dic-2026). Aplicada en gestion-arestora.
-- La llena el ciclo semanal del cerebro leyendo páginas públicas de amazon.es
-- (5 competidores por producto propio). Sin datos de compradores.
create table if not exists public.amz_competencia_foto (
  id bigserial primary key,
  fecha date not null default (now() at time zone 'Europe/Madrid')::date,
  asin_propio text not null,
  asin text not null,
  titulo text,
  precio numeric,
  valoracion numeric,
  resenas integer,
  posicion integer,
  busqueda text,
  fuente text not null default 'amazon.es pública',
  unique (fecha, asin_propio, asin, busqueda));
alter table public.amz_competencia_foto enable row level security;
revoke all on public.amz_competencia_foto from anon, authenticated;
