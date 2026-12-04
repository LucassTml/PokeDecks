-- Busca rápida. Como função SQL, o texto chegava como parâmetro e o plano genérico montava a lista inteira
-- (27 mil cartas, cada uma cruzada com todas as coleções) antes de filtrar: 0,3 s por tecla. Em plpgsql com
-- EXECUTE, cada chamada é planejada com os valores de verdade. Resultado e ordem continuam os mesmos.
create or replace function public.search_cards(
  p_query text default '', p_language text default null, p_set text default null, p_rarity text default null,
  p_type text default null, p_min numeric default null, p_max numeric default null, p_dex integer default null,
  p_illustrator text default null, p_order text default 'relevancia', p_limit integer default 24, p_offset integer default 0)
returns setof public.card_list language plpgsql stable set search_path = '' as $fn$
begin
  return query execute $q$
    with termos as (
      select '%' || replace(replace(replace(t, '\', '\'), '%', '\%'), '_', '\_') || '%' as padrao
      from unnest(regexp_split_to_array($1, '\s+')) t where t <> '')
    select l.* from public.card_list l
    where not exists (select 1 from termos where l.search_text not like padrao)
      and ($2::text is null or l.language = $2)
      and ($3::text is null or l.set_id = $3)
      and ($4::text is null or l.rarity = $4)
      and ($5::text is null or $5 = any (l.types))
      and ($6::numeric is null or l.price_brl >= $6)
      and ($7::numeric is null or l.price_brl <= $7)
      and ($8::integer is null or $8 = any (l.dex))
      and ($9::text is null or l.illustrator = $9)
    order by
      -- Nome igual ao digitado vem primeiro; sem texto, a comparação nem é feita.
      case when $10 = 'relevancia' and $1 <> '' and public.sem_acento(l.name) = $1 then 0 else 1 end,
      case when $10 = 'preco_asc' then l.price_brl end asc nulls last,
      case when $10 = 'preco_desc' then l.price_brl end desc nulls last,
      case when $10 = 'data' then l.release_date end desc nulls last,
      case when $10 = 'relevancia' then l.price_brl end desc nulls last,
      l.release_date desc nulls last, l.number_sort, l.id
    limit least(greatest($11, 1), 100) offset greatest($12, 0)$q$
  using trim(public.sem_acento(left(coalesce(p_query, ''), 120))), p_language, p_set, p_rarity, p_type, p_min, p_max,
        p_dex, p_illustrator, coalesce(p_order, 'relevancia'), coalesce(p_limit, 24), coalesce(p_offset, 0);
end $fn$;
