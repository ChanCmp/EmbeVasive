import 'server-only';
/* Query baca yang dipakai Route Handlers.
   Angka turunan (stok, consumed/baseline/drop) dihitung di sini, bukan di browser. */
import { getCurrentPet, getServiceClient } from '@/backend/supabase';
import { fail } from '@/backend/http';
import { classifyAll } from '@/shared/domain/severity';
import { deviceView, normalizeSchedule } from '@/shared/domain/derive';
import { nextFeeding } from '@/shared/domain/next-feed';

const DAY = 86400000;
const BASELINE_EXTRA_DAYS = 14; // riwayat tambahan supaya baseline (10 sesi normal) bisa dihitung
const FEEDING_COLS = 'id, schedule_id, device_id, pet_id, scheduled_at, dispensed_g, leftover_g, status, synced_at';

const num = (v) => (v == null ? null : Number(v));
const toFeeding = (f) => ({ ...f, dispensed_g: num(f.dispensed_g), leftover_g: num(f.leftover_g) });

/** Supabase tidak bisa dihubungi → 503 dengan pesan yang jelas (bukan 500 umum). */
export async function q(builder) {
  const { data, error } = await builder;
  if (error) {
    if (/failed to fetch|fetch failed|network/i.test(error.message)) {
      fail('Server tidak bisa terhubung ke Supabase. Cek .env.local, atau project Supabase sedang di-pause (buka supabase.com → Restore project).', 503);
    }
    throw error;
  }
  return data;
}

/** Device milik user; 404 bila tidak ada (ownership check). */
export async function ownedDeviceOrFail(userId, deviceId) {
  const { data, error } = await getServiceClient()
    .from('devices').select('*').eq('id', deviceId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) fail('Perangkat tidak ditemukan.', 404);
  return data;
}

/** Pet milik device; 404 bila tidak ada (untuk route alat: pet harus ada). */
export async function petOrFail(deviceId) {
  const pet = await getCurrentPet(deviceId);
  if (!pet) fail('Pet belum terdaftar. Jalankan database/seed.sql.', 404);
  return pet;
}

/** Schedule milik user + daftar device_id yang terpaut (urut jam). */
export async function userSchedulesWithLinks(userId) {
  const db = getServiceClient();
  const schedules = await q(db.from('feeding_schedule').select('*').eq('user_id', userId).order('feed_time'));
  if (!schedules.length) return [];
  const links = await q(db.from('schedule_device').select('schedule_id, device_id')
    .in('schedule_id', schedules.map((s) => s.id)));
  const bySchedule = new Map();
  for (const l of links) {
    if (!bySchedule.has(l.schedule_id)) bySchedule.set(l.schedule_id, []);
    bySchedule.get(l.schedule_id).push(l.device_id);
  }
  return schedules.map((s) => ({ ...normalizeSchedule(s), device_ids: (bySchedule.get(s.id) || []).sort((a, b) => a - b) }));
}

/** Validasi kepemilikan devices; 404 bila ada yang tidak milik user. */
export async function assertOwnedDevices(userId, deviceIds) {
  if (!deviceIds.length) return;
  const found = await q(getServiceClient().from('devices').select('id').in('id', deviceIds).eq('user_id', userId));
  if (found.length !== deviceIds.length) fail('Device tidak ditemukan.', 404);
}

/** Ganti keterkaitan devices untuk sebuah schedule (validasi kepemilikan devices). */
export async function replaceScheduleDeviceLinks(userId, scheduleId, deviceIds) {
  const db = getServiceClient();
  if (!deviceIds.length) {
    await q(db.from('schedule_device').delete().eq('schedule_id', scheduleId));
    return;
  }
  const found = await q(db.from('devices').select('id').in('id', deviceIds).eq('user_id', userId));
  if (found.length !== deviceIds.length) fail('Device tidak ditemukan.', 404);
  await q(db.from('schedule_device').delete().eq('schedule_id', scheduleId));
  const { error } = await db.from('schedule_device').insert(deviceIds.map((device_id) => ({ schedule_id: scheduleId, device_id })));
  if (error) throw error;
}

export async function feedingsSince(petId, fromMs) {
  const rows = await q(getServiceClient().from('feedings').select(FEEDING_COLS)
    .eq('pet_id', petId).gte('scheduled_at', new Date(fromMs).toISOString()).order('scheduled_at'));
  return rows.map(toFeeding);
}

/** Feedings dengan angka turunan; status tetap dari DB (threshold baru hanya untuk sesi baru). */
export async function classifiedFeedings(pet, days) {
  const rows = await feedingsSince(pet.id, Date.now() - (days + BASELINE_EXTRA_DAYS) * DAY);
  return classifyAll(rows, pet, { keepStatus: true });
}

/** Satu device + data turunan (stok/online/next feed). api_key_hash dihapus. */
export async function deviceWithView(dev, pet, schedulesWithLinks) {
  const weekAgo = Date.now() - 7 * DAY;
  const refilled = dev.hopper_refilled_at ? new Date(dev.hopper_refilled_at).getTime() : weekAgo;
  const { api_key_hash, ...safe } = dev;
  const row = {
    ...safe,
    bowl_weight_g: num(dev.bowl_weight_g),
    hopper_level_pct: num(dev.hopper_level_pct),
    hopper_capacity_g: num(dev.hopper_capacity_g),
  };
  const feedings = pet ? await feedingsSince(pet.id, Math.min(weekAgo, refilled)) : [];
  const view = deviceView(row, feedings);
  const linked = (schedulesWithLinks || []).filter((s) => s.device_ids.includes(dev.id));
  const next = nextFeeding(linked);
  return {
    ...view,
    pet: pet ? { id: pet.id, name: pet.name, photo_url: pet.photo_url } : null,
    next_feed: next ? { feed_time: next.feed_time, at: next.at } : null,
  };
}

export async function deviceWithPetView(userId, deviceId, { requirePet = false } = {}) {
  const dev = await ownedDeviceOrFail(userId, deviceId);
  const pet = await getCurrentPet(dev.id);
  if (!pet && requirePet) fail('Pet belum terdaftar. Jalankan database/seed.sql.', 404);
  const schedules = await userSchedulesWithLinks(userId);
  return { dev: await deviceWithView(dev, pet, schedules), pet };
}

