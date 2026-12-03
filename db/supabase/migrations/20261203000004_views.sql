-- Views que o site lê. security_invoker mantém a RLS das tabelas de origem.
create view public.card_list with (security_invoker = true) as
select c.id, c.tcg_id, c.set_id, s.name as set_name, s.series, s.release_date, s.official, c.language, c.name, c.name_en,
       c.number, c.number_sort, c.rarity, c.rarity_rank, c.category, c.types, c.illustrator, c.image, c.dex, c.search_text,
       v.id as variant_id, v.finish, m.price_brl, m.min_brl, m.max_brl, m.source, m.kind, m.captured_at,
       m.change_7, m.change_30, m.sparkline, m.score, m.level, m.reasons, m.partial, m.fair_brl
from public.cards c
join public.sets s on s.id = c.set_id
left join public.card_variants v on v.card_id = c.id and v.is_primary
left join public.variant_market m on m.variant_id = v.id;

create view public.set_summary with (security_invoker = true) as
select s.*, coalesce(t.cards, 0) as cards, coalesce(t.priced, 0) as priced, t.value_brl, t.unreliable_brl, t.updated_prices
from public.sets s
left join (
  select c.set_id, count(*) as cards, count(m.price_brl) as priced, sum(m.price_brl) as value_brl,
         sum(m.price_brl) filter (where m.level = 'Não confiável') as unreliable_brl, max(m.captured_at) as updated_prices
  from public.cards c
  left join public.card_variants v on v.card_id = c.id and v.is_primary
  left join public.variant_market m on m.variant_id = v.id
  group by c.set_id
) t on t.set_id = s.id;

-- Rankings só aceitam selo confiável e preço mínimo (evita "alta de 300%" em carta de R$ 0,20).
create view public.movers with (security_invoker = true) as
select * from public.card_list where level = 'Confiável' and price_brl >= 5 and change_7 is not null;

create view public.opportunity_list with (security_invoker = true) as
select o.kind as opportunity, o.source as opportunity_source, o.price_brl as opportunity_brl, o.reference_brl, o.discount, o.reason,
       o.updated_at, c.id, c.name, c.number, c.language, c.image, c.set_name, c.rarity, v.id as variant_id, v.finish,
       m.level, m.score, m.sparkline, m.price_brl, m.captured_at
from public.opportunities o
join public.card_variants v on v.id = o.variant_id
join public.card_list c on c.id = v.card_id
join public.variant_market m on m.variant_id = o.variant_id
where m.level <> 'Não confiável';

create view public.calendar with (security_invoker = true) as
select 'set:' || id as key, id as set_id, language, name, release_date, total, 'TCGdex' as origin,
       'https://api.tcgdex.net/v2/' || language || '/sets/' || tcg_id as source_url, null::text as notes
from public.sets where release_date is not null and origin = 'tcgdex'
union all
select 'rel:' || id, set_id, language, name, release_date, null, 'Cadastro', source_url, notes from public.releases;

create view public.holdings with (security_invoker = true) as
select user_id, variant_id, condition, grader, grade,
       sum(case kind when 'buy' then quantity else -quantity end) as quantity
from public.transactions group by 1, 2, 3, 4, 5
having sum(case kind when 'buy' then quantity else -quantity end) > 0;

create view public.daily_prices with (security_invoker = true) as
select distinct on (variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date)
       variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date as day,
       brl, min_brl, max_brl, currency, average, captured_at, rate, rate_day
from public.price_snapshots
order by variant_id, source, kind, (captured_at at time zone 'America/Sao_Paulo')::date, captured_at desc;

create view public.daily_sales with (security_invoker = true) as
select variant_id, source, (sold_at at time zone 'America/Sao_Paulo')::date as day, sum(quantity)::integer as quantity,
       sum(brl * quantity) / sum(quantity) as brl
from public.sales group by 1, 2, 3;

-- Última leitura por fonte: alimenta a comparação na página da carta.
create view public.latest_prices with (security_invoker = true) as
select distinct on (variant_id, source, kind, condition) *
from public.price_snapshots order by variant_id, source, kind, condition, captured_at desc;

create view public.latest_sealed with (security_invoker = true) as
select distinct on (p.id) p.id, p.set_id, p.name, p.kind, p.packs, p.url, x.source, x.captured_at, x.currency, x.price, x.brl
from public.sealed_products p join public.sealed_prices x on x.product_id = p.id
order by p.id, x.captured_at desc;

-- Coletor com duas falhas seguidas vira alerta no admin.
create view public.job_health with (security_invoker = true) as
with ordenado as (
  select *, row_number() over (partition by job order by started_at desc) as n
  from public.job_runs where status <> 'running')
select job, max(status) filter (where n = 1) as last_status, max(error) filter (where n = 1) as last_error,
       max(started_at) filter (where n = 1) as last_run, max(started_at) filter (where status in ('ok', 'partial')) as last_ok,
       count(*) filter (where n <= 2 and status in ('failed', 'blocked')) = 2 as alert
from ordenado group by job;

create function public.search_cards(
  p_query text default '', p_language text default null, p_set text default null, p_rarity text default null,
  p_type text default null, p_min numeric default null, p_max numeric default null, p_dex integer default null,
  p_illustrator text default null, p_order text default 'relevancia', p_limit integer default 24, p_offset integer default 0)
returns setof public.card_list language sql stable set search_path = '' as $$
  with termos as (
    select '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%' as padrao
    from unnest(regexp_split_to_array(trim(public.sem_acento(left(coalesce(p_query, ''), 120))), '\s+')) t where t <> '')
  select l.* from public.card_list l
  where not exists (select 1 from termos where l.search_text not like padrao)
    and (p_language is null or l.language = p_language)
    and (p_set is null or l.set_id = p_set)
    and (p_rarity is null or l.rarity = p_rarity)
    and (p_type is null or p_type = any (l.types))
    and (p_min is null or l.price_brl >= p_min)
    and (p_max is null or l.price_brl <= p_max)
    and (p_dex is null or p_dex = any (l.dex))
    and (p_illustrator is null or l.illustrator = p_illustrator)
  order by
    case when p_order = 'relevancia' and public.sem_acento(l.name) = trim(public.sem_acento(coalesce(p_query, ''))) then 0 else 1 end,
    case when p_order = 'preco_asc' then l.price_brl end asc nulls last,
    case when p_order = 'preco_desc' then l.price_brl end desc nulls last,
    case when p_order = 'data' then l.release_date end desc nulls last,
    case when p_order = 'relevancia' then l.price_brl end desc nulls last,
    l.release_date desc nulls last, l.number_sort, l.id
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
$$;

-- Evolução do custo de completar a coleção: cartas que o usuário ainda não tem.
create function public.collection_progress() returns table (
  set_id text, set_name text, language text, logo text, total bigint, owned bigint, missing_brl numeric, missing_unpriced bigint,
  variants_total bigint, variants_owned bigint)
language sql stable set search_path = '' as $$
  with meus as (select distinct variant_id from public.holdings where user_id = (select auth.uid())),
  colecoes as (
    select c.set_id from meus join public.card_variants v on v.id = meus.variant_id join public.cards c on c.id = v.card_id
    union select g.set_id from public.collection_goals g where g.user_id = (select auth.uid()))
  select s.id, s.name, s.language, s.logo,
    count(distinct c.id), count(distinct c.id) filter (where t.tem),
    sum(m.price_brl) filter (where not t.tem and v.is_primary),
    count(*) filter (where not t.tem and v.is_primary and m.price_brl is null),
    count(v.id), count(v.id) filter (where v.id in (select variant_id from meus))
  from colecoes x join public.sets s on s.id = x.set_id join public.cards c on c.set_id = s.id
  join public.card_variants v on v.card_id = c.id
  left join public.variant_market m on m.variant_id = v.id
  cross join lateral (select exists (
    select 1 from public.card_variants o join meus on meus.variant_id = o.id where o.card_id = c.id) as tem) t
  group by s.id
$$;
