-- Urutan migrasi DB lama: (1) migrate-pairing-code.sql → (2) migrate-multi-device.sql
--   → (3) migrate-device-archive.sql → (4) migrate-reverse-pair.sql
--   → (5) migrate-rate-limit.sql → (6) migrate-reclassify-target.sql.
-- Rate-limit lintas-instance untuk pairing (serverless-safe).
create table if not exists public.pair_rate_limits (
  key text primary key,
  count int not null default 0,
  window_start timestamptz not null default now()
);
alter table public.pair_rate_limits enable row level security;

create or replace function public.pair_rate_allow(p_key text, p_max int, p_window_min int)
returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  insert into public.pair_rate_limits as r (key, count, window_start)
  values (p_key, 1, now())
  on conflict (key) do update
    set count = case when r.window_start < now() - make_interval(mins => p_window_min) then 1 else r.count + 1 end,
        window_start = case when r.window_start < now() - make_interval(mins => p_window_min) then now() else r.window_start end
  returning (r.count <= p_max) into ok;
  return ok;
end $$;

revoke execute on function public.pair_rate_allow(text, int, int) from public, anon, authenticated;
grant execute on function public.pair_rate_allow(text, int, int) to service_role;
