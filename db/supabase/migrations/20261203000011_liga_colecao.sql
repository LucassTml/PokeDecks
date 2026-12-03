-- A página da coleção na Liga traz todas as cartas de uma vez: é o rodízio diário.
alter table public.sets add column liga_checked timestamptz;

-- O preço da Liga no gráfico, no selo e na carteira é o publicado por ela (menor, médio e maior da carta), que existe
-- igual na página da coleção e na da carta. Os anúncios por estado ficam só na tabela da página da carta.
create or replace view public.daily_prices with (security_invoker = true) as
select distinct on (variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date)
       variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date as day,
       brl, min_brl, max_brl, currency, average, captured_at, rate, rate_day
from public.price_snapshots
where condition = 'unspecified'
order by variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date, captured_at desc;

create or replace view public.latest_prices with (security_invoker = true) as
select distinct on (p.variant_id, p.source, p.kind, p.condition) p.*
from public.price_snapshots p
where p.condition = 'unspecified' or p.captured_at = (
  select max(x.captured_at) from public.price_snapshots x
  where x.variant_id = p.variant_id and x.source = p.source and x.condition <> 'unspecified')
order by p.variant_id, p.source, p.kind, p.condition, p.captured_at desc;

-- Menor preço em estado quase novo: é o que pode virar "boa compra" (o menor geral pode ser de carta danificada).
alter table public.variant_market add column liga_nm_min_brl numeric, add column liga_nm_at timestamptz;
