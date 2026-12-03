-- Ganho de cada dia, calculado por posição. A primeira cotação de uma carta não é valorização e fica de fora.
alter table public.portfolio_value_daily add column gain numeric not null default 0;
