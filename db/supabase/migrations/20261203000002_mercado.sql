-- Preços, vendas, câmbio e camada analítica.
create table public.fx_rates (
  day date not null,
  currency text not null check (currency in ('USD', 'EUR', 'JPY')),
  rate numeric not null check (rate > 0),
  primary key (day, currency)
);

-- Câmbio válido na data: última PTAX igual ou anterior. Nunca usa taxa futura.
create function public.fx_on(p_currency text, p_day date) returns numeric
language sql stable set search_path = '' as $$
  select case when p_currency = 'BRL' then 1 else (
    select rate from public.fx_rates where currency = p_currency and day <= p_day order by day desc limit 1) end
$$;

create table public.price_snapshots (
  variant_id text not null references public.card_variants on delete cascade,
  source text not null check (source in ('liga', 'tcgplayer', 'cardmarket', 'cardrush', 'yuyutei')),
  condition text not null default 'unspecified',
  kind text not null default 'pedido' check (kind in ('pedido', 'vendido', 'referencia')),
  origin text not null default 'leitura' check (origin in ('leitura', 'historico_fonte')),
  captured_at timestamptz not null,
  currency text not null,
  minimum numeric,
  average numeric,
  maximum numeric,
  offers integer check (offers >= 0),
  sellers integer check (sellers >= 0),
  top_seller_share numeric check (top_seller_share between 0 and 1),
  brl numeric not null check (brl >= 0),
  min_brl numeric,
  max_brl numeric,
  rate numeric not null check (rate > 0),
  rate_day date,
  primary key (variant_id, source, condition, kind, captured_at)
);
create index prices_recent on public.price_snapshots (variant_id, source, captured_at desc);
create index prices_day on public.price_snapshots (source, captured_at);

create table public.sales (
  id text primary key,                      -- hash estável: evita duplicar a mesma venda
  variant_id text not null references public.card_variants on delete cascade,
  source text not null,
  sold_at timestamptz not null,
  currency text not null default 'BRL',
  price numeric not null check (price > 0),
  brl numeric not null check (brl > 0),
  quantity integer not null default 1 check (quantity > 0),
  condition text
);
create index sales_recent on public.sales (variant_id, sold_at desc);

create table public.reliability_scores (
  variant_id text not null references public.card_variants on delete cascade,
  source text not null,
  day date not null,
  score integer not null check (score between 0 and 100),
  level text not null check (level in ('Confiável', 'Atenção', 'Não confiável')),
  reasons jsonb not null default '[]',
  disabled jsonb not null default '[]',
  partial boolean not null,
  primary key (variant_id, source, day)
);

create table public.fair_prices (
  variant_id text not null references public.card_variants on delete cascade,
  day date not null,
  brl numeric not null check (brl > 0),
  method text not null check (method in ('vendas', 'internacional', 'misto')),
  sales_used integer not null default 0,
  primary key (variant_id, day)
);

-- Retrato atual de cada variante, recalculado pelo job de métricas. É o que as listas leem.
create table public.variant_market (
  variant_id text primary key references public.card_variants on delete cascade,
  source text not null,
  kind text not null,
  price_brl numeric not null,
  min_brl numeric,
  max_brl numeric,
  captured_at timestamptz not null,
  change_7 numeric,
  change_30 numeric,
  sparkline jsonb not null default '[]',
  liga_min_brl numeric,
  liga_avg_brl numeric,
  international_brl numeric,
  japan_brl numeric,
  fair_brl numeric,
  fair_method text,
  score integer,
  level text,
  reasons jsonb not null default '[]',
  partial boolean,
  median_30 numeric,
  sales_30 integer,
  updated_at timestamptz not null default now()
);
create index market_level on public.variant_market (level, change_7);

create table public.opportunities (
  variant_id text not null references public.card_variants on delete cascade,
  kind text not null check (kind in ('compra', 'queda_referencia', 'importacao')),
  source text not null,
  price_brl numeric not null,
  reference_brl numeric not null,
  discount numeric not null,
  reason text not null,
  updated_at timestamptz not null default now(),
  primary key (variant_id, kind)
);

create table public.market_indices (
  key text not null,                        -- set:pt:sv03.5 | era:sv | top100
  label text not null,
  day date not null,
  value numeric not null,
  members integer not null,
  primary key (key, day)
);

create table public.launch_curves (
  language text not null,
  rarity text not null,
  day_offset integer not null,
  median_ratio numeric not null,
  p25 numeric not null,
  p75 numeric not null,
  sample integer not null,
  sets integer not null,
  primary key (language, rarity, day_offset)
);

create table public.sealed_products (
  id text primary key,                      -- fonte:id
  set_id text not null references public.sets on delete cascade,
  name text not null,
  kind text not null check (kind in ('booster', 'caixa', 'etb', 'outro')),
  packs integer,
  tcgplayer_id integer,
  url text
);

create table public.sealed_prices (
  product_id text not null references public.sealed_products on delete cascade,
  source text not null,
  captured_at timestamptz not null,
  currency text not null,
  price numeric not null check (price > 0),
  brl numeric not null check (brl > 0),
  primary key (product_id, source, captured_at)
);

-- Chance de sair por raridade: só entra com a fonte citada.
create table public.pull_rates (
  set_id text not null references public.sets on delete cascade,
  rarity text not null,
  chance numeric not null check (chance > 0 and chance <= 12),
  source_url text not null check (source_url like 'https://%'),
  source_note text not null,
  updated_at timestamptz not null default now(),
  primary key (set_id, rarity)
);

create table public.job_runs (
  id bigint generated always as identity primary key,
  job text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'partial', 'blocked', 'failed')),
  counts jsonb not null default '{}',
  error text
);
create index job_runs_recent on public.job_runs (job, started_at desc);

-- Fila da coleta sob demanda: um único worker a consome, respeitando o ritmo da fonte.
create table public.collection_requests (
  id bigint generated always as identity primary key,
  variant_id text not null references public.card_variants on delete cascade,
  source text not null default 'liga',
  requester text,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'no_price', 'pending_match', 'blocked', 'failed')),
  error text,
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create unique index one_open_request on public.collection_requests (variant_id, source) where status in ('queued', 'running');
create index requests_queue on public.collection_requests (status, requested_at);
