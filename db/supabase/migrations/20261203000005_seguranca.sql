-- RLS e permissões. Regra: nada é visível sem GRANT e política explícitos.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  -- Leitura pública
  foreach t in array array['sets', 'rarity_ranks', 'cards', 'card_variants', 'fx_rates', 'price_snapshots', 'sales',
    'reliability_scores', 'fair_prices', 'variant_market', 'opportunities', 'market_indices', 'launch_curves',
    'sealed_products', 'sealed_prices', 'pull_rates', 'releases', 'pokemon'] loop
    execute format('create policy leitura_publica on public.%I for select using (true)', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
  -- Edição pelo admin
  foreach t in array array['sets', 'rarity_ranks', 'cards', 'card_variants', 'source_mappings', 'card_equivalents',
    'releases', 'pull_rates'] loop
    execute format('create policy admin_edita on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  foreach t in array array['job_runs', 'collection_requests'] loop
    execute format('create policy admin_le on public.%I for select to authenticated using (public.is_admin())', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  -- Dados do próprio usuário, com edição direta
  foreach t in array array['watchlist', 'alerts', 'push_subscriptions', 'collection_goals'] loop
    execute format('create policy dono on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  -- Dados do próprio usuário, só leitura (escrita por função ou worker)
  foreach t in array array['transactions', 'portfolio_value_daily', 'alert_events', 'notification_outbox'] loop
    execute format('create policy dono_le on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create policy vinculos_visiveis on public.source_mappings for select using (status in ('approved', 'automatic'));
grant select on public.source_mappings to anon, authenticated;
create policy equivalentes_visiveis on public.card_equivalents for select using (status = 'approved');
grant select on public.card_equivalents to anon, authenticated;

create policy perfil_proprio on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy perfil_edita on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select on public.profiles to authenticated;
grant update (slug, display_name, is_public, show_values, valuation, email_alerts, telegram_chat_id, updated_at) on public.profiles to authenticated;

grant select on public.card_list, public.set_summary, public.movers, public.opportunity_list, public.calendar,
  public.daily_prices, public.daily_sales, public.latest_prices, public.latest_sealed to anon, authenticated;
grant select on public.holdings, public.job_health to authenticated;
grant execute on function public.sem_acento(text), public.fx_on(text, date), public.is_admin() to anon, authenticated;
grant execute on function public.search_cards(text, text, text, text, text, numeric, numeric, integer, text, text, integer, integer) to anon, authenticated;
grant execute on function public.collection_progress() to authenticated;

create function public.criar_perfil() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger novo_usuario after insert on auth.users for each row execute function public.criar_perfil();

-- Carteira: grava um ou vários lançamentos de forma atômica. O saldo é verificado em todas as datas,
-- para que uma compra ou venda retroativa não deixe outra venda sem lastro.
create function public.conferir_saldo(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare falha record;
begin
  select variant_id, condition into falha from (
    select variant_id, condition, sum(case kind when 'buy' then quantity else -quantity end) over (
      partition by variant_id, condition, grader, grade order by day, created_at, id) as saldo
    from public.transactions where user_id = p_user) s where saldo < 0 limit 1;
  if found then
    raise exception 'A saída excede o saldo nessa data para a mesma condição.' using errcode = 'check_violation';
  end if;
end $$;

create function public.record_transactions(p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare dono uuid := auth.uid(); item jsonb; novos integer := 0; linha public.transactions;
begin
  if dono is null then raise exception 'Entre na sua conta para registrar.' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 500 then
    raise exception 'Envie de 1 a 500 lançamentos.' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(dono::text, 0));
  for item in select * from jsonb_array_elements(p_items) loop
    if (item ->> 'day')::date > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'A data não pode estar no futuro.' using errcode = 'check_violation';
    end if;
    select * into linha from public.transactions where id = (item ->> 'id')::uuid;
    if found then
      -- O mesmo identificador reenviado não duplica o lote.
      if linha.user_id <> dono then raise exception 'Identificador já utilizado.' using errcode = 'unique_violation'; end if;
      continue;
    end if;
    insert into public.transactions (id, user_id, variant_id, kind, quantity, unit_brl, day, condition, grader, grade, store, notes)
    values ((item ->> 'id')::uuid, dono, item ->> 'variant_id', item ->> 'kind', (item ->> 'quantity')::integer,
      (item ->> 'unit_brl')::numeric, (item ->> 'day')::date, item ->> 'condition', coalesce(item ->> 'grader', ''),
      coalesce(item ->> 'grade', ''), coalesce(item ->> 'store', ''), coalesce(item ->> 'notes', ''));
    novos := novos + 1;
  end loop;
  perform public.conferir_saldo(dono);
  return novos;
end $$;

create function public.delete_transaction(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare dono uuid := auth.uid();
begin
  perform pg_advisory_xact_lock(hashtextextended(dono::text, 0));
  delete from public.transactions where id = p_id and user_id = dono;
  if not found then raise exception 'Lançamento não encontrado.' using errcode = 'no_data_found'; end if;
  perform public.conferir_saldo(dono);
end $$;
grant execute on function public.record_transactions(jsonb), public.delete_transaction(uuid) to authenticated;

-- Coleta sob demanda ao abrir a carta. Cache de 6 h, um pedido aberto por variante e limite por visitante.
create function public.request_collection(p_variant text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare origem text; ultimo public.collection_requests; abertos integer; leitura timestamptz; bloqueio public.collection_requests;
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
  if ultimo.status in ('queued', 'running') then return jsonb_build_object('status', ultimo.status, 'id', ultimo.id); end if;
  -- Bloqueio da fonte vale para todas as cartas: não insiste por 1 h.
  select * into bloqueio from public.collection_requests
    where source = 'liga' and status = 'blocked' and finished_at > now() - interval '1 hour' order by id desc limit 1;
  if found then
    return jsonb_build_object('status', 'blocked', 'error', bloqueio.error, 'finished_at', bloqueio.finished_at, 'captured_at', leitura);
  end if;
  if ultimo.status in ('done', 'no_price', 'pending_match', 'failed') and ultimo.finished_at > now() - interval '1 hour' then
    return jsonb_build_object('status', ultimo.status, 'error', ultimo.error, 'finished_at', ultimo.finished_at, 'captured_at', leitura);
  end if;
  origem := coalesce(auth.uid()::text, md5(coalesce(split_part(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for', ',', 1), 'local')));
  perform pg_advisory_xact_lock(hashtextextended('coleta:' || origem, 0));
  select count(*) into abertos from public.collection_requests where requester = origem and requested_at > now() - interval '1 hour';
  if abertos >= 30 then return jsonb_build_object('status', 'limited', 'captured_at', leitura); end if;
  if (select count(*) from public.collection_requests where status = 'queued') >= 200 then
    return jsonb_build_object('status', 'limited', 'captured_at', leitura);
  end if;
  insert into public.collection_requests (variant_id, requester) values (p_variant, origem)
    on conflict do nothing returning * into ultimo;
  return jsonb_build_object('status', 'queued', 'id', ultimo.id, 'captured_at', leitura);
end $$;

create function public.collection_status(p_variant text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', status, 'error', error, 'requested_at', requested_at, 'finished_at', finished_at)
  from public.collection_requests where variant_id = p_variant and source = 'liga' order by id desc limit 1
$$;

create function public.register_view(p_card text) returns void
language sql security definer set search_path = '' as $$
  insert into public.card_views (card_id, views) select id, 1 from public.cards where id = p_card
  on conflict (card_id, day) do update set views = public.card_views.views + 1
$$;

-- Situação pública dos coletores: sem mensagens internas.
create function public.source_status() returns table (job text, status text, last_run timestamptz, last_ok timestamptz)
language sql stable security definer set search_path = '' as $$
  select job, last_status, last_run, last_ok from public.job_health
$$;

create function public.public_profile(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', coalesce(p.display_name, p.slug), 'slug', p.slug, 'show_values', p.show_values,
    'cards', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'name', l.name, 'number', l.number, 'set_name', l.set_name, 'language', l.language, 'image', l.image,
        'rarity', l.rarity, 'finish', v.finish, 'condition', h.condition, 'grader', h.grader, 'grade', h.grade, 'quantity', h.quantity,
        'value_brl', case when p.show_values and h.grader = '' then m.price_brl * h.quantity end)
        order by l.rarity_rank desc, l.name)
      from public.holdings h join public.card_variants v on v.id = h.variant_id join public.card_list l on l.id = v.card_id
      left join public.variant_market m on m.variant_id = v.id where h.user_id = p.user_id), '[]'::jsonb))
  from public.profiles p where p.slug = p_slug and p.is_public
$$;
grant execute on function public.request_collection(text), public.collection_status(text), public.register_view(text),
  public.source_status(), public.public_profile(text) to anon, authenticated;

-- Cobertura da Liga por coleção, calculada só com vínculos confirmados.
create function public.mapping_coverage() returns table (set_id text, set_name text, language text, liga_code text,
  cards bigint, mapped bigint, pending bigint)
language sql stable set search_path = '' as $$
  select s.id, s.name, s.language, s.liga_code, count(distinct c.id),
    count(distinct c.id) filter (where m.status in ('approved', 'automatic')),
    count(distinct c.id) filter (where m.status = 'pending')
  from public.sets s join public.cards c on c.set_id = s.id join public.card_variants v on v.card_id = c.id
  left join public.source_mappings m on m.variant_id = v.id and m.source = 'liga'
  where public.is_admin() group by s.id
$$;
grant execute on function public.mapping_coverage() to authenticated;
