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
