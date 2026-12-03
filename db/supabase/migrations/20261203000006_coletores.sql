-- Controle dos coletores em lote e armação dos alertas.
alter table public.sets add column tcgplayer_group integer, add column yuyutei_checked timestamptz, add column yuyutei_status text;

create table public.history_files (day date primary key, rows integer not null, imported_at timestamptz not null default now());
alter table public.history_files enable row level security;

-- "Selo ficou verde" só dispara na passagem: se já está verde na criação, o alerta espera ele sair e voltar.
create function public.armar_alerta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.last_fired_at := null;
  new.armed := new.kind <> 'seal_green' or not exists (
    select 1 from public.variant_market where variant_id = new.variant_id and level = 'Confiável');
  return new;
end $$;
revoke execute on function public.armar_alerta() from public, anon, authenticated;
create trigger alerta_novo before insert on public.alerts for each row execute function public.armar_alerta();
