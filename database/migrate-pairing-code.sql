-- Urutan migrasi DB lama: (1) migrate-pairing-code.sql → (2) migrate-multi-device.sql
--   → (3) migrate-device-archive.sql → (4) migrate-reverse-pair.sql
--   → (5) migrate-rate-limit.sql → (6) migrate-reclassify-target.sql.
-- ════════════════════════════════════════════════════════════
-- Pet Feeder — migrasi NON-destruktif untuk DB yang sudah ada
-- (dibuat sebelum devices.pairing_code ada).
--
-- Jalankan SEKALI saja di Supabase SQL Editor untuk database lama.
-- Aman dijalankan berulang (semua langkah idempotent).
-- TIDAK menghapus atau mengganti data apa pun — hanya menambah/melengkapi kolom.
-- Untuk fresh DB: schema.sql sudah membuat pairing_code di CREATE TABLE,
-- jangan jalankan berbarengan dengan schema.sql.
-- ════════════════════════════════════════════════════════════

-- 1) Tambah kolom (jika belum ada). Default membuat kode random untuk setiap
--    baris existing sekaligus.
alter table public.devices
  add column if not exists pairing_code text;

-- 2) Lengkapi baris yang NULL (kode random seperti di CREATE TABLE schema.sql).
update public.devices
  set pairing_code = upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 10))
  where pairing_code is null;

-- 3) Batasi bukan-NULL + unik.
alter table public.devices
  alter column pairing_code set not null;

create unique index if not exists devices_pairing_code_key
  on public.devices (pairing_code);

-- 4) Verifikasi: semua baris punya kode unik.
select count(*) as devices_total,
       count(*) filter (where pairing_code is not null) as devices_with_code,
       count(distinct pairing_code) as distinct_codes
  from public.devices;
