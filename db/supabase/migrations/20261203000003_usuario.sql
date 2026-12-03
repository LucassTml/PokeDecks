-- Carteira, desejos, alertas e perfil. Tudo protegido por RLS na migração de segurança.
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  slug text unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  display_name text check (length(display_name) <= 60),
  is_public boolean not null default false,
  show_values boolean not null default false,
  valuation text not null default 'media' check (valuation in ('media', 'minimo', 'justo')),
  email_alerts boolean not null default true,
  telegram_chat_id text,
  updated_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  variant_id text not null references public.card_variants,
  kind text not null check (kind in ('buy', 'sell', 'trade')),
  quantity integer not null check (quantity between 1 and 100000),
  unit_brl numeric(16, 2) not null check (unit_brl >= 0),
  day date not null,
  condition text not null check (condition in ('M', 'NM', 'SP', 'MP', 'HP', 'D')),
  grader text not null default '' check (length(grader) <= 20),
  grade text not null default '' check (length(grade) <= 10),
  store text not null default '' check (length(store) <= 120),
  notes text not null default '' check (length(notes) <= 1000),
  created_at timestamptz not null default clock_timestamp(),
  check ((grader = '') = (grade = ''))
);
create index transactions_owner on public.transactions (user_id, variant_id, condition, grader, grade, day, created_at, id);

create table public.portfolio_value_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  value numeric not null,
  cost numeric not null,
  missing integer not null default 0,
  unreliable_value numeric not null default 0,
  primary key (user_id, day)
);

create table public.watchlist (
  user_id uuid not null references auth.users (id) on delete cascade,
  variant_id text not null references public.card_variants on delete cascade,
  target_brl numeric(16, 2) check (target_brl > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, variant_id)
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  variant_id text not null references public.card_variants on delete cascade,
  kind text not null check (kind in ('below', 'seal_green', 'drop_pct')),
  threshold numeric,
  channel text not null default 'email' check (channel in ('email', 'telegram', 'push')),
  active boolean not null default true,
  armed boolean not null default true,      -- rearma quando a condição deixa de valer
  last_fired_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind = 'seal_green' or threshold > 0),
  check (kind <> 'drop_pct' or threshold < 100)
);
create index alerts_active on public.alerts (variant_id) where active;

create table public.alert_events (
  id bigint generated always as identity primary key,
  alert_id uuid not null references public.alerts on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  fired_at timestamptz not null default now(),
  message text not null
);

create table public.notification_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  channel text not null check (channel in ('email', 'telegram', 'push')),
  subject text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'disabled')),
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create table public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%'),
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create table public.collection_goals (
  user_id uuid not null references auth.users (id) on delete cascade,
  set_id text not null references public.sets on delete cascade,
  kind text not null check (kind in ('all', 'master', 'rarity')),
  rarity text not null default '',
  primary key (user_id, set_id, kind, rarity),
  check ((kind = 'rarity') = (rarity <> ''))
);
