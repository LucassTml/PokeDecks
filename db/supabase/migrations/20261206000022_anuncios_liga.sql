-- Anúncios da Liga um a um (loja, cidade, estado, idioma, acabamento e preço), da última leitura da página da carta,
-- pela fila ou pelo botão de captura. Só o que a página mostra abertamente: anúncio de preço escondido entra na contagem.
create table public.liga_listings (
  variant_id text not null references public.card_variants on delete cascade,
  captured_at timestamptz not null,
  store_id text not null,
  store text,
  city text,
  uf text,
  rating numeric,
  physical boolean not null default false,
  condition text not null,
  language text not null,
  finish text not null,
  graded boolean not null default false,
  price numeric not null check (price > 0),
  photo boolean not null default false
);
create index liga_listings_variante on public.liga_listings (variant_id, price);
alter table public.liga_listings enable row level security;
create policy leitura_publica on public.liga_listings for select using (true);
grant select on public.liga_listings to anon, authenticated;

create table public.liga_listing_reads (
  variant_id text primary key references public.card_variants on delete cascade,
  captured_at timestamptz not null,
  listings integer not null,
  hidden integer not null,
  origin text not null check (origin in ('fila', 'captura'))
);
alter table public.liga_listing_reads enable row level security;
create policy leitura_publica on public.liga_listing_reads for select using (true);
grant select on public.liga_listing_reads to anon, authenticated;
