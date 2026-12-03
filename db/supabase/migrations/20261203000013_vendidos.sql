-- Resumo público de vendas da Liga (últimos 3 meses): menor, médio e maior preço vendido e o piso de unidades da faixa publicada.
-- A lista de vendas, uma a uma, exige login na Liga e não é lida.
alter table public.variant_market
  add column sold_90_avg_brl numeric,
  add column sold_90_min_brl numeric,
  add column sold_90_units integer,
  add column sold_90_at timestamptz;
alter table public.fair_prices drop constraint if exists fair_prices_method_check;
alter table public.fair_prices add constraint fair_prices_method_check check (method in ('vendas', 'vendas_3m', 'misto', 'misto_3m', 'internacional'));
