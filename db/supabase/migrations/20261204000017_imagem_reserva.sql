-- Carta sem foto no TCGdex ganha uma imagem de reserva: a mesma carta em inglês no TCGdex ou o produto no TCGplayer.
-- A lista mostra a reserva quando falta a própria, e diz de onde ela veio para a página avisar.
alter table public.cards
  add column image_alt text,
  add column image_alt_source text check (image_alt_source in ('tcgdex_en', 'tcgplayer'));

create or replace view public.card_list with (security_invoker = true) as
select c.id, c.tcg_id, c.set_id, s.name as set_name, s.series, s.release_date, s.official, c.language, c.name, c.name_en,
       c.number, c.number_sort, c.rarity, c.rarity_rank, c.category, c.types, c.illustrator,
       coalesce(c.image, c.image_alt) as image, c.dex, c.search_text,
       v.id as variant_id, v.finish, m.price_brl, m.min_brl, m.max_brl, m.source, m.kind, m.captured_at,
       m.change_7, m.change_30, m.sparkline, m.score, m.level, m.reasons, m.partial, m.fair_brl,
       case when c.image is null then c.image_alt_source end as image_alt_source
from public.cards c
join public.sets s on s.id = c.set_id
left join public.card_variants v on v.card_id = c.id and v.is_primary
left join public.variant_market m on m.variant_id = v.id;

-- A visão de altas e baixas lista as colunas da lista de cartas; recriada para levar a coluna nova.
create or replace view public.movers with (security_invoker = true) as
select * from public.card_list where level = 'Confiável' and price_brl >= 5 and change_7 is not null;
