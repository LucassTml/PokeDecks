-- Leitura da Liga vale 24 h: preço por estado muda devagar, e cada página nova custa 6 minutos de fila.
create or replace function public.request_collection(p_variant text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare origem text; ultimo public.collection_requests; leitura timestamptz; anuncios timestamptz; bloqueio public.collection_requests;
begin
  if not exists (select 1 from public.card_variants where id = p_variant) then
    raise exception 'Variante desconhecida.' using errcode = 'no_data_found';
  end if;
  select max(captured_at), max(captured_at) filter (where condition <> 'unspecified') into leitura, anuncios
    from public.price_snapshots where variant_id = p_variant and source = 'liga' and origin = 'leitura';
  if anuncios > now() - interval '24 hours' then
    return jsonb_build_object('status', 'cached', 'captured_at', anuncios);
  end if;
  select * into ultimo from public.collection_requests where variant_id = p_variant and source = 'liga' order by id desc limit 1;
  if ultimo.status = 'running' then return jsonb_build_object('status', 'running', 'captured_at', leitura); end if;
  if ultimo.status = 'queued' then
    update public.collection_requests set priority = 0 where id = ultimo.id and priority > 0;
    return public.collection_status(p_variant) || jsonb_build_object('captured_at', leitura);
  end if;
  -- Bloqueio da fonte vale para todas as cartas: não insiste por 1 h.
  select * into bloqueio from public.collection_requests
    where source = 'liga' and status = 'blocked' and finished_at > now() - interval '1 hour' order by id desc limit 1;
  if found then
    return jsonb_build_object('status', 'blocked', 'finished_at', bloqueio.finished_at, 'captured_at', leitura);
  end if;
  if ultimo.status in ('done', 'no_price', 'pending_match', 'failed') and ultimo.finished_at > now() - interval '6 hours' then
    return jsonb_build_object('status', ultimo.status, 'finished_at', ultimo.finished_at, 'captured_at', leitura);
  end if;
  origem := coalesce(auth.uid()::text, md5(coalesce(split_part(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', ',', 1), 'local')));
  perform pg_advisory_xact_lock(hashtextextended('coleta:' || origem, 0));
  if (select count(*) from public.collection_requests where requester = origem and requested_at > now() - interval '1 hour') >= 10
     or (select count(*) from public.collection_requests where status = 'queued' and priority = 0) >= 100 then
    return jsonb_build_object('status', 'limited', 'captured_at', leitura);
  end if;
  insert into public.collection_requests (variant_id, requester, priority) values (p_variant, origem, 0) on conflict do nothing;
  return public.collection_status(p_variant) || jsonb_build_object('captured_at', leitura);
end $$;

-- Preço por estado (NM, SP, MP, HP, D) na Liga, dia a dia, para o gráfico da carta. "NM" já inclui M.
-- Anúncios de outro idioma ("NM·EN") ficam de fora: são outra carta para quem compra.
create view public.daily_condition_prices with (security_invoker = true) as
select distinct on (variant_id, condition, (captured_at at time zone 'America/Sao_Paulo')::date)
       variant_id, condition, (captured_at at time zone 'America/Sao_Paulo')::date as day, brl, min_brl, max_brl, offers
from public.price_snapshots
where source = 'liga' and kind = 'pedido' and condition in ('NM', 'SP', 'MP', 'HP', 'D')
order by variant_id, condition, (captured_at at time zone 'America/Sao_Paulo')::date, captured_at desc;
grant select on public.daily_condition_prices to anon, authenticated;

-- Lacrados brasileiros: produtos da Liga (boosters, caixas, ETBs, blisters, boxes e latas) com menor, médio e maior
-- preço dos anúncios. Os do TCGplayer continuam, como referência internacional.
alter table public.sealed_products drop constraint sealed_products_kind_check;
alter table public.sealed_products add constraint sealed_products_kind_check
  check (kind in ('booster', 'caixa', 'etb', 'blister', 'box', 'lata', 'outro'));
alter table public.sealed_products add column image text, add column region text not null default 'internacional';
update public.sealed_products set region = 'internacional';
alter table public.sealed_prices add column min_brl numeric, add column max_brl numeric, add column offers integer;
alter table public.sets add column liga_sealed_checked timestamptz;

create view public.sealed_list with (security_invoker = true) as
select distinct on (p.id) p.id, p.name, p.kind, p.packs, p.url, p.image, p.region, p.set_id, s.name as set_name, s.language,
       s.release_date, s.logo, x.source, x.captured_at, x.brl, x.min_brl, x.max_brl, x.offers
from public.sealed_products p
join public.sealed_prices x on x.product_id = p.id
join public.sets s on s.id = p.set_id
order by p.id, x.captured_at desc;
grant select on public.sealed_list to anon, authenticated;
