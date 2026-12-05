-- Imagens que o TCGdex declara mas não publica (resposta 404) e cartas sem foto ganham a do pokemontcg.io, que tem as
-- coleções em inglês completas. Logos que faltam no TCGdex vêm do mesmo lugar, pela coleção em inglês correspondente.
alter table public.cards add column image_broken boolean not null default false, add column image_checked_at timestamptz;
alter table public.cards drop constraint cards_image_alt_source_check;
alter table public.cards add constraint cards_image_alt_source_check check (image_alt_source in ('tcgdex_en', 'tcgplayer', 'pokemontcg'));
alter table public.sets add column logo_alt text;

create or replace view public.card_list with (security_invoker = true) as
select c.id, c.tcg_id, c.set_id, s.name as set_name, s.series, s.release_date, s.official, c.language, c.name, c.name_en,
       c.number, c.number_sort, c.rarity, c.rarity_rank, c.category, c.types, c.illustrator,
       coalesce(case when c.image_broken then null else c.image end, c.image_alt) as image, c.dex, c.search_text,
       v.id as variant_id, v.finish, m.price_brl, m.min_brl, m.max_brl, m.source, m.kind, m.captured_at,
       m.change_7, m.change_30, m.sparkline, m.score, m.level, m.reasons, m.partial, m.fair_brl,
       case when c.image is null or c.image_broken then c.image_alt_source end as image_alt_source
from public.cards c
join public.sets s on s.id = c.set_id
left join public.card_variants v on v.card_id = c.id and v.is_primary
left join public.variant_market m on m.variant_id = v.id;

create or replace view public.set_summary with (security_invoker = true) as
select s.id, s.tcg_id, s.language, s.name, s.name_en, s.series, s.series_id, s.release_date, s.total, s.official,
       coalesce(s.logo_alt, s.logo) as logo, s.symbol, s.liga_url, s.liga_code, s.origin, s.updated_at,
       coalesce(t.cards, 0) as cards, coalesce(t.priced, 0) as priced, t.value_brl, t.unreliable_brl, t.updated_prices
from public.sets s
left join (
  select c.set_id, count(*) as cards, count(m.price_brl) as priced, sum(m.price_brl) as value_brl,
         sum(m.price_brl) filter (where m.level = 'Não confiável') as unreliable_brl, max(m.captured_at) as updated_prices
  from public.cards c
  left join public.card_variants v on v.card_id = c.id and v.is_primary
  left join public.variant_market m on m.variant_id = v.id
  group by c.set_id) t on t.set_id = s.id;
