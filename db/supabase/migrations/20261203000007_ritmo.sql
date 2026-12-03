-- Ritmo das fontes, compartilhado entre execuções: um reinício do worker não pode furar o intervalo pedido pelo robots.txt.
create table public.source_state (
  source text primary key,
  next_at timestamptz not null default now(),
  interval_seconds numeric not null default 0,
  robots text,
  robots_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.source_state enable row level security;
create policy admin_le on public.source_state for select to authenticated using (public.is_admin());
grant select on public.source_state to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.source_state from anon, authenticated;

-- Os pedidos do rodízio usam a mesma fila, sempre depois dos pedidos de quem abriu a carta.
alter table public.collection_requests add column priority integer not null default 1;
create index requests_order on public.collection_requests (source, status, priority, id);

create or replace function public.request_collection(p_variant text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare origem text; ultimo public.collection_requests; leitura timestamptz; bloqueio public.collection_requests;
begin
  if not exists (select 1 from public.card_variants where id = p_variant) then
    raise exception 'Variante desconhecida.' using errcode = 'no_data_found';
  end if;
  select max(captured_at) into leitura from public.price_snapshots
    where variant_id = p_variant and source = 'liga' and origin = 'leitura';
  if leitura > now() - interval '6 hours' then
    return jsonb_build_object('status', 'cached', 'captured_at', leitura);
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

-- Situação do pedido com posição na fila e previsão, calculada pelo ritmo real da fonte.
create or replace function public.collection_status(p_variant text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', r.status, 'requested_at', r.requested_at, 'finished_at', r.finished_at,
    'ahead', (select count(*) from public.collection_requests o where o.source = 'liga' and o.status in ('queued', 'running')
              and (o.status = 'running' or (o.priority, o.id) < (r.priority, r.id)) and r.status = 'queued' and o.id <> r.id),
    'interval_seconds', s.interval_seconds, 'next_at', s.next_at)
  from public.collection_requests r left join public.source_state s on s.source = 'liga'
  where r.variant_id = p_variant and r.source = 'liga' order by r.id desc limit 1
$$;
