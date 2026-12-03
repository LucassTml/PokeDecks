-- Catálogo: coleções, cartas, variantes, raridades e mapeamento entre fontes.
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- unaccent() não é IMMUTABLE; este invólucro permite usá-lo em índices.
create function public.sem_acento(texto text) returns text
language sql immutable parallel safe strict set search_path = ''
as $$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, texto)) $$;

create table public.sets (
  id text primary key,                      -- idioma:codigo, ex.: pt:sv03.5
  tcg_id text not null,
  language text not null check (language in ('pt', 'ja')),
  name text not null,
  name_en text,
  series text,
  series_id text,
  release_date date,
  total integer,
  official integer,
  logo text,
  symbol text,
  liga_url text,
  liga_code text,
  origin text not null default 'tcgdex' check (origin in ('tcgdex', 'manual')),
  updated_at timestamptz not null default now()
);

create table public.rarity_ranks (
  rarity text not null,
  era text not null default '*',
  weight integer not null,
  primary key (rarity, era)
);

create table public.cards (
  id text primary key,                      -- idioma:codigo-numero, ex.: pt:sv03.5-199
  tcg_id text not null,
  set_id text not null references public.sets,
  language text not null check (language in ('pt', 'ja')),
  name text not null,
  name_en text,
  number text not null,
  number_sort integer not null default 0,
  rarity text,
  rarity_rank integer not null default 0,
  category text,
  illustrator text,
  image text,
  english_id text,
  types text[] not null default '{}',
  dex integer[] not null default '{}',
  origin text not null default 'tcgdex' check (origin in ('tcgdex', 'manual')),
  search_text text not null default '',
  detailed_at timestamptz,                  -- quando a ficha completa foi lida
  updated_at timestamptz not null default now()
);
create index cards_by_set on public.cards (set_id, number_sort);
create index cards_by_dex on public.cards using gin (dex);
create index cards_by_illustrator on public.cards (illustrator);
create index cards_search on public.cards using gin (search_text extensions.gin_trgm_ops);
create index cards_detail_queue on public.cards (detailed_at nulls first);

-- Texto de busca: nome (PT/JP), nome em inglês, número e coleção, sem acento.
create function public.preencher_busca() returns trigger
language plpgsql set search_path = '' as $$
declare colecao public.sets;
begin
  select * into colecao from public.sets where id = new.set_id;
  new.search_text := public.sem_acento(concat_ws(' ',
    new.name, new.name_en, new.number,
    new.number || '/' || to_char(coalesce(colecao.official, 0), 'FM9000'),
    ltrim(new.number, '0') || '/' || coalesce(colecao.official, 0),
    colecao.name, colecao.name_en, new.tcg_id));
  return new;
end $$;
create trigger cards_busca before insert or update of name, name_en, number, set_id, tcg_id
  on public.cards for each row execute function public.preencher_busca();

create table public.card_variants (
  id text primary key,                      -- carta|acabamento
  card_id text not null references public.cards on delete cascade,
  finish text not null,
  is_primary boolean not null default false,
  tcgplayer_id integer,
  cardmarket_id integer,
  unique (card_id, finish)
);
create unique index one_primary_per_card on public.card_variants (card_id) where is_primary;
create index variants_tcgplayer on public.card_variants (tcgplayer_id);

create table public.source_mappings (
  variant_id text not null references public.card_variants on delete cascade,
  source text not null check (source in ('liga', 'myp_cards', 'tcgplayer', 'cardmarket', 'cardrush', 'yuyutei')),
  external_id text,
  url text,
  confidence numeric check (confidence between 0 and 1),
  status text not null default 'pending' check (status in ('pending', 'approved', 'automatic', 'rejected')),
  reason text,
  candidates jsonb not null default '[]',
  checked_at timestamptz,
  reviewed_at timestamptz,
  primary key (variant_id, source),
  -- O widget do MYP só aceita ID numérico e a URL do próprio produto.
  constraint myp_valido check (source <> 'myp_cards' or status = 'rejected' or (
    external_id ~ '^\d{1,10}$' and url ~ ('^https://mypcards\.com/pokemon/produto/' || external_id || '(/|$)'))),
  constraint liga_valida check (source <> 'liga' or url is null or url like 'https://www.ligapokemon.com.br/%')
);
create index mappings_fila on public.source_mappings (source, status, checked_at nulls first);

-- Espécies, derivadas dos nomes do próprio catálogo (usadas na busca e na página por Pokémon).
create table public.pokemon (dex integer primary key, name text not null, name_ja text);

-- Ligação JP <-> internacional (mesma arte): sempre revisada antes de aparecer.
create table public.card_equivalents (
  ja_card_id text not null references public.cards on delete cascade,
  pt_card_id text not null references public.cards on delete cascade,
  confidence numeric not null check (confidence between 0 and 1),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reason text,
  reviewed_at timestamptz,
  primary key (ja_card_id, pt_card_id)
);

create table public.releases (
  id uuid primary key default gen_random_uuid(),
  language text not null check (language in ('pt', 'ja')),
  name text not null,
  release_date date not null,
  set_id text references public.sets,
  source_url text not null,
  notes text
);

create table public.card_views (
  card_id text not null references public.cards on delete cascade,
  day date not null default current_date,
  views integer not null default 0,
  primary key (card_id, day)
);

create table public.admin_users (user_id uuid primary key references auth.users (id) on delete cascade);

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()))
$$;
