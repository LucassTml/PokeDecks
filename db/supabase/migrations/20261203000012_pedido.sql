-- O clique na carta busca os anúncios por estado; o preço publicado que veio da página da coleção não dispensa essa leitura.
create or replace function public.request_collection(p_variant text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare origem text; ultimo public.collection_requests; leitura timestamptz; anuncios timestamptz; bloqueio public.collection_requests;
begin
  if not exists (select 1 from public.card_variants where id = p_variant) then
    raise exception 'Variante desconhecida.' using errcode = 'no_data_found';
  end if;
  select max(captured_at), max(captured_at) filter (where condition <> 'unspecified') into leitura, anuncios
    from public.price_snapshots where variant_id = p_variant and source = 'liga' and origin = 'leitura';
  if anuncios > now() - interval '6 hours' then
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
