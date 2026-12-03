-- Valores disponíveis para os filtros da busca.
create view public.card_facets with (security_invoker = true) as
select 'raridade' as kind, language, rarity as value, max(rarity_rank) as rank, count(*) as cards
from public.cards where rarity is not null group by 2, 3
union all
select 'tipo', language, t, 0, count(*) from public.cards, unnest(types) t group by 2, 3;
grant select on public.card_facets to anon, authenticated;

-- Raridades e contagem por coleção, usadas no valor esperado do booster.
create view public.set_rarities with (security_invoker = true) as
select c.set_id, c.rarity, max(c.rarity_rank) as rank, count(*) as cards, count(m.price_brl) as priced,
       avg(m.price_brl) filter (where m.level is distinct from 'Não confiável') as avg_brl, sum(m.price_brl) as total_brl
from public.cards c
left join public.card_variants v on v.card_id = c.id and v.is_primary
left join public.variant_market m on m.variant_id = v.id
where c.rarity is not null group by 1, 2;
grant select on public.set_rarities to anon, authenticated;
