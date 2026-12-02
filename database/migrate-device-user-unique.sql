-- ════════════════════════════════════════════════════════════
-- Pet Feeder — migrasi NON-destruktif untuk DB yang sudah ada
-- (untuk memaksa 1 device per user di level DB).
--
-- Jalankan SEKALI saja di Supabase SQL Editor untuk database lama.
-- Aman dijalankan berulang (index dibuat IF NOT EXISTS).
-- TIDAK menghapus atau mengganti data apa pun — hanya menambah index.
-- Untuk fresh DB: schema.sql sudah membuat index ini di CREATE TABLE,
-- jangan jalankan berbarengan dengan schema.sql.
-- ════════════════════════════════════════════════════════════

create unique index if not exists devices_user_id_key
  on public.devices (user_id) where user_id is not null;

-- Verifikasi: semua user yang terhubung punya 1 device saja.
select user_id, count(*) as devices
  from public.devices
  where user_id is not null
  group by user_id
  having count(*) > 1;
