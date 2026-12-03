-- A Liga separa os anúncios por estado de conservação. O preço da carta (gráfico, selo, carteira) é o de Near Mint;
-- os outros estados aparecem só na tabela da página da carta.
create or replace view public.daily_prices with (security_invoker = true) as
select distinct on (variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date)
       variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date as day,
       brl, min_brl, max_brl, currency, average, captured_at, rate, rate_day
from public.price_snapshots
where condition in ('unspecified', 'NM')
order by variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date, captured_at desc;

-- Só a leitura mais recente da fonte: um estado que sumiu dos anúncios não continua aparecendo como atual.
create or replace view public.latest_prices with (security_invoker = true) as
select distinct on (p.variant_id, p.source, p.kind, p.condition) p.*
from public.price_snapshots p
where p.source <> 'liga' or p.captured_at = (select max(x.captured_at) from public.price_snapshots x
                                             where x.variant_id = p.variant_id and x.source = p.source)
order by p.variant_id, p.source, p.kind, p.condition, p.captured_at desc;
