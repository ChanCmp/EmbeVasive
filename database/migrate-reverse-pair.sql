-- Urutan migrasi DB lama: (1) migrate-pairing-code.sql → (2) migrate-multi-device.sql
--   → (3) migrate-device-archive.sql → (4) migrate-reverse-pair.sql
--   → (5) migrate-rate-limit.sql → (6) migrate-reclassify-target.sql.
-- Migrasi: Reverse-Claim (pairing_tokens + devices.hardware_id)
-- Non-destruktif. Bukan bagian schema.sql yang DROP CASCADE —
-- satu klik di SQL Editor SUDAH BUKAN bahaya data, hanya ADD/CREATE.
--
-- Yang berubah:
--   1) devices ditambah kolom hardware_id text (MAC address ESP32, unique)
--   2) pairing_tokens: token 6 digit kerja sementara (10 menit, sekali pakai)
--
-- JANGAN tambahkan RLS policy SELECT/INSERT untuk role anon/authenticated pada
-- pairing_tokens — hanya service_role backend yang membacanya (backend memakai
-- service role key, RLS dilewati). Jangan buat policy baru di tabel ini.
--
-- pairing_code devices lama TETAP ada (back-compat unpair_device RPC + seed.sql).

alter table public.devices add column if not exists hardware_id text;

create unique index if not exists devices_hardware_id_key
  on public.devices (hardware_id) where hardware_id is not null;

create table if not exists public.pairing_tokens (
  token       text primary key,
  user_id     uuid not null references public.users (id) on delete cascade,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  device_id   bigint references public.devices (id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists pairing_tokens_user_idx
  on public.pairing_tokens (user_id, created_at desc);

alter table public.pairing_tokens enable row level security;
-- RLS diaktifkan tanpa policy: hanya service_role yang bisa baca/tulis.

-- RPC atomik untuk /api/device/pair (1 transaksi penuh)
create or replace function public.pair_device_with_token(
  p_token text,
  p_hardware_id text,
  p_api_key_hash text,
  p_pairing_code text,
  p_device_name text default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_tok public.pairing_tokens%rowtype;
  v_dev public.devices%rowtype;
  v_now timestamptz := now();
  v_name text;
begin
  select * into v_tok
    from public.pairing_tokens
    where token = p_token
    for update;
  if not found or v_tok.used_at is not null or v_tok.expires_at <= v_now then
    raise exception 'token_invalid';
  end if;

  select * into v_dev
    from public.devices
    where hardware_id = p_hardware_id
    for update;

  if found and v_dev.user_id is not null and v_dev.user_id <> v_tok.user_id then
    raise exception 'device_owned_by_other';
  end if;

  v_name := nullif(btrim(coalesce(p_device_name, '')), '');

  if found then
    update public.devices set
      user_id = v_tok.user_id,
      name = coalesce(v_name, name),
      api_key_hash = p_api_key_hash,
      pairing_code = p_pairing_code,
      hopper_refilled_at = v_now,
      paired_at = v_now,
      last_seen_at = v_now
    where id = v_dev.id
    returning * into v_dev;
  else
    insert into public.devices (
      user_id, name, hardware_id, api_key_hash, pairing_code,
      hopper_capacity_g, hopper_refilled_at, paired_at, last_seen_at
    ) values (
      v_tok.user_id,
      coalesce(v_name, 'PawFeeder ' || replace(right(p_hardware_id, 5), ':', '')),
      p_hardware_id, p_api_key_hash, p_pairing_code,
      1000, v_now, v_now, v_now
    )
    returning * into v_dev;
  end if;

  update public.pairing_tokens
    set used_at = v_now, device_id = v_dev.id
    where token = p_token;

  return jsonb_build_object('device_id', v_dev.id, 'device_name', v_dev.name);
end;
$$;

revoke execute on function public.pair_device_with_token(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.pair_device_with_token(text, text, text, text, text) to service_role;
