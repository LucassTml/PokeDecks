-- Guia de compra por carta, recalculado com as métricas: preço atual, referência brasileira, preço bom e o que a
-- curva de lançamento ainda prevê para coleções novas. Sem referência brasileira, a situação diz isso; nada é estimado.
create table public.buy_guides (
  variant_id text primary key references public.card_variants on delete cascade,
  current_brl numeric,
  current_kind text check (current_kind in ('nm', 'geral')),   -- menor quase nova ou menor de qualquer estado
  current_at timestamptz,
  reference_brl numeric,
  reference_kind text check (reference_kind in ('vendas_3m', 'justo_vendas', 'mediana_30')),
  good_brl numeric,
  status text not null check (status in ('bom', 'perto', 'acima', 'sem_referencia', 'sem_preco')),
  launch_day integer,                 -- dias desde o lançamento da coleção, só para coleções novas
  expected_change numeric,            -- variação mediana que a curva ainda prevê até o fim da janela
  wait boolean,                       -- a curva ainda prevê queda relevante: "espere para comprar"
  updated_at timestamptz not null default now()
);
create index buy_guides_status on public.buy_guides (status);
create index buy_guides_novas on public.buy_guides (launch_day) where launch_day is not null;
alter table public.buy_guides enable row level security;
create policy leitura_publica on public.buy_guides for select using (true);
grant select on public.buy_guides to anon, authenticated;

-- Parte da variante, e não da principal: a lista de desejos pode guardar outro acabamento.
create view public.buy_list with (security_invoker = true) as
select g.*, c.id, c.name, c.number, c.language, coalesce(c.image, c.image_alt) as image,
       case when c.image is null then c.image_alt_source end as image_alt_source,
       c.set_id, s.name as set_name, s.release_date, s.official, c.rarity, c.rarity_rank, v.finish,
       m.level, m.score, m.sparkline, m.fair_brl, m.price_brl, m.source, m.captured_at
from public.buy_guides g
join public.card_variants v on v.id = g.variant_id
join public.cards c on c.id = v.card_id
join public.sets s on s.id = c.set_id
left join public.variant_market m on m.variant_id = g.variant_id;
grant select on public.buy_list to anon, authenticated;

-- Queda na própria Liga: menor preço atual bem abaixo da mediana das leituras de 30 dias.
alter table public.opportunities drop constraint opportunities_kind_check;
alter table public.opportunities add constraint opportunities_kind_check
  check (kind in ('compra', 'queda_referencia', 'queda_liga', 'importacao'));
