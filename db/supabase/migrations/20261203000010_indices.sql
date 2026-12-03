-- Índices disponíveis, sem carregar todos os pontos.
create view public.index_list with (security_invoker = true) as
select key, max(label) as label, max(day) as day, count(*) as points from public.market_indices group by key having count(*) > 1;
grant select on public.index_list to anon, authenticated;
