-- Buscas de lacrados na Liga: uma por coleção em português dos últimos 5 anos (pelo nome), mais as divididas por
-- categoria quando a busca da coleção passa de 40 itens, mais as buscas por categoria inteira (boxes com promo,
-- latas, kits), que trazem produtos sem o nome da coleção. A fila atende as vencidas, uma por vez.
create table public.sealed_searches (
  term text primary key,
  set_id text references public.sets on delete cascade,
  every_hours integer not null,
  checked_at timestamptz,
  found integer,
  total integer
);
alter table public.sealed_searches enable row level security;

-- Box de promo sem coleção no nome fica sem coleção: aparece no grupo "Boxes e coleções especiais".
alter table public.sealed_products alter column set_id drop not null;

create or replace view public.sealed_list with (security_invoker = true) as
select distinct on (p.id) p.id, p.name, p.kind, p.packs, p.url, p.image, p.region, p.set_id, s.name as set_name, s.language,
       s.release_date, s.logo, x.source, x.captured_at, x.brl, x.min_brl, x.max_brl, x.offers
from public.sealed_products p
join public.sealed_prices x on x.product_id = p.id
left join public.sets s on s.id = p.set_id
order by p.id, x.captured_at desc;
