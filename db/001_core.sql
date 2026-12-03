begin;
create table if not exists public.sets (
 id text primary key, language text not null check(language in ('pt','ja')), name text not null, series text, release_date date, total integer, logo text, liga_url text
);
create table if not exists public.rarity_ranks (rarity text not null, era text not null default '*', weight integer not null, primary key (rarity,era));
create table if not exists public.cards (
 id text primary key, set_id text not null references sets, name text not null, number text not null, language text not null, rarity text, illustrator text, image text, english_id text, types text[] default '{}', dex integer[], catalog jsonb not null default '{}'
);
create index if not exists cards_by_set on cards(set_id,number);
create table if not exists public.card_variants (id text primary key, card_id text not null references cards, finish text not null, unique(card_id,finish));
create table if not exists public.source_mappings (
 variant_id text not null references card_variants, source text not null, external_id text, url text, confidence numeric check(confidence between 0 and 1), status text not null default 'pending' check(status in ('pending','approved','automatic')), reviewed_at timestamptz, primary key(variant_id,source)
);
create table if not exists public.fx_rates(day date, currency text, rate numeric not null check(rate>0), primary key(day,currency));
create table if not exists public.price_snapshots (
 variant_id text references card_variants, source text, condition text default 'unspecified', captured_at timestamptz not null, currency text not null, minimum numeric, average numeric, maximum numeric, offers integer, sellers integer, brl numeric not null check(brl>=0), rate numeric not null check(rate>0), rate_day date, min_brl numeric, max_brl numeric, primary key(variant_id,source,condition,captured_at)
);
create index if not exists prices_recent on price_snapshots(variant_id,source,captured_at desc);
create table if not exists public.sales(id text primary key,variant_id text not null references card_variants,source text not null,sold_at timestamptz not null,brl numeric not null,quantity integer not null check(quantity>0),condition text);
create table if not exists public.reliability_scores(variant_id text references card_variants,source text,day date,score integer check(score between 0 and 100),level text,reasons jsonb,partial boolean not null,primary key(variant_id,source,day));
create table if not exists public.job_runs(id bigint generated always as identity primary key,job text not null,started_at timestamptz default now(),ended_at timestamptz,status text not null default 'running',counts jsonb not null default '{}',error text);
create table if not exists public.transactions(
 id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,variant_id text not null references card_variants,kind text not null check(kind in ('buy','sell')),quantity integer not null check(quantity>0),unit_brl numeric(16,2) not null check(unit_brl>=0),day date not null,condition text not null,store text,notes text,created_at timestamptz not null default now()
);
create index if not exists transactions_owner on transactions(user_id,variant_id,condition,day,created_at,id);
create table if not exists public.portfolio_value_daily(user_id uuid references auth.users(id) on delete cascade,day date,value numeric,cost numeric,missing integer not null default 0,primary key(user_id,day));
create table if not exists public.admin_users(user_id uuid primary key references auth.users(id) on delete cascade);
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.admin_users where user_id=(select auth.uid()))
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
do $$
declare t text;
begin
 foreach t in array array['sets','rarity_ranks','cards','card_variants','source_mappings','fx_rates','price_snapshots','sales','reliability_scores','job_runs','transactions','portfolio_value_daily','admin_users'] loop
 execute format('alter table public.%I enable row level security',t);
 end loop;
 foreach t in array array['sets','rarity_ranks','cards','card_variants','fx_rates','price_snapshots','sales','reliability_scores'] loop
 execute format('create policy read_public on public.%I for select using(true)',t);
 execute format('grant select on public.%I to anon,authenticated',t);
 end loop;
 foreach t in array array['sets','cards','card_variants','rarity_ranks','source_mappings'] loop
 execute format('create policy admin_edit on public.%I for all to authenticated using(public.is_admin()) with check(public.is_admin())',t);
 execute format('grant insert,update,delete on public.%I to authenticated',t);
 end loop;
end $$;
create policy visible_mappings on source_mappings for select using(status in ('approved','automatic'));
grant select on source_mappings to anon,authenticated;
create policy admin_runs on job_runs for select to authenticated using(public.is_admin());
grant select on job_runs to authenticated;
create policy own_ledger on transactions for select to authenticated using(user_id=(select auth.uid()));
create policy own_values on portfolio_value_daily for select to authenticated using(user_id=(select auth.uid()));
grant select on transactions,portfolio_value_daily to authenticated;
revoke insert,update,delete on transactions,portfolio_value_daily from anon,authenticated;
-- Serializa o saldo e verifica também vendas posteriores a um lançamento retroativo.
create or replace function record_transaction(p_id uuid,p_variant text,p_kind text,p_quantity integer,p_unit numeric,p_day date,p_condition text,p_store text default '',p_notes text default '') returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare owner_id uuid:=auth.uid(); existing transactions; balance_min numeric;
begin
 if owner_id is null or p_day>current_date or p_day is null then raise exception 'Usuário ou data inválida'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into existing from transactions where id=p_id;
 if found then
 if existing.user_id=owner_id and existing.variant_id=p_variant and existing.kind=p_kind and existing.quantity=p_quantity and existing.unit_brl=p_unit and existing.day=p_day and existing.condition=p_condition then return p_id; end if;
 raise exception 'Identificador de operação já utilizado';
 end if;
 insert into transactions(id,user_id,variant_id,kind,quantity,unit_brl,day,condition,store,notes) values(p_id,owner_id,p_variant,p_kind,p_quantity,p_unit,p_day,p_condition,p_store,p_notes);
 select min(balance) into balance_min from (select sum(case kind when 'buy' then quantity else -quantity end) over(order by day,created_at,id) balance from transactions where user_id=owner_id and variant_id=p_variant and condition=p_condition) s;
 if balance_min<0 then raise exception 'Quantidade superior ao saldo na data da venda'; end if;
 return p_id;
end $$;
revoke all on function record_transaction(uuid,text,text,integer,numeric,date,text,text,text) from public;
grant execute on function record_transaction(uuid,text,text,integer,numeric,date,text,text,text) to authenticated;
create view public.holdings with (security_invoker=true) as select user_id,variant_id,condition,sum(case kind when 'buy' then quantity else -quantity end) quantity from transactions group by user_id,variant_id,condition having sum(case kind when 'buy' then quantity else -quantity end)>0;
grant select on holdings to authenticated;
create view public.latest_prices with (security_invoker=true) as select distinct on (variant_id,source,condition) * from price_snapshots order by variant_id,source,condition,captured_at desc;
grant select on latest_prices to anon,authenticated;
commit;
