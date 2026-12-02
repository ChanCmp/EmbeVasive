/* Implementasi data MOCK (tanpa database). Aktif bila NEXT_PUBLIC_USE_MOCK=true.
   Nama & bentuk fungsi sama persis dengan lib/data/api-supabase.js. */
import { getDB as getMockDB } from './mock-data';
import { classifyAll, currentBaseline } from '@/shared/domain/severity';
import { buildNotifications, deviceView } from '@/shared/domain/derive';
import { addReadIds, readIds } from '@/frontend/utils/read-state';
import { nextFeeding } from '@/shared/domain/next-feed';

const PHOTO_KEY_PREFIX = 'petfeeder.petPhoto';
const photoKey = (device_id) => PHOTO_KEY_PREFIX + '.' + device_id;
const DAY = 86400000;

let photoLoaded = false;
function getDB() {
  const db = getMockDB();
  if (!photoLoaded) {
    photoLoaded = true;
    for (const p of db.pets || []) {
      try {
        const saved = localStorage.getItem(photoKey(p.device_id));
        if (saved) p.photo_url = saved;
      } catch { /* storage diblokir */ }
    }
  }
  return db;
}

const delay = (v, ms = 180) => new Promise((r) => setTimeout(() => r(structuredClone(v)), ms));
const scheduleRows = () => getDB().feeding_schedule.map((s) => ({ ...s }));
const feedingsFor = (deviceId) => getDB().feedings.filter((f) => f.device_id === deviceId);
const petFor = (deviceId) => getDB().pets.find((p) => p.device_id === deviceId);
const deviceFor = (deviceId) => getDB().devices.find((d) => d.id === deviceId);

const viewFor = (dev, feedings, schedules) => {
  const v = deviceView(dev, feedings);
  const linked = schedules.filter((s) => s.device_ids.includes(dev.id));
  const next = nextFeeding(linked);
  return { ...v, next_feed: next ? { feed_time: next.feed_time, at: next.at.toISOString() } : null };
};
const classifiedFor = (deviceId) => {
  const db = getDB();
  const pet = petFor(deviceId);
  return classifyAll(feedingsFor(deviceId), pet);
};

export const getSession = async () => {
  const db = getDB();
  return delay({ ...db.users[0], devices: db.devices.filter((d) => d.user_id).map((d) => ({ id: d.id, name: d.name })) }, 50);
};
export const signIn = async () => {};
export const signUp = async () => true;
export const signOut = async () => {};

export const getDevice = async (device_id) => {
  const db = getDB();
  const dev = deviceFor(device_id);
  if (!dev) throw new Error('Perangkat tidak ditemukan.');
  const pet = petFor(device_id);
  const v = viewFor(dev, feedingsFor(device_id), scheduleRows());
  return delay({ ...v, pet: pet ? { id: pet.id, name: pet.name, photo_url: pet.photo_url } : null });
};
export const getPet = async (device_id) => {
  const pet = petFor(device_id);
  if (!pet) throw new Error('Pet belum terdaftar. Jalankan database/seed.sql.');
  return delay(pet);
};

export const getSchedules = async () => delay(scheduleRows().sort((a, b) => a.feed_time.localeCompare(b.feed_time)));

export async function addSchedule({ feed_time, device_ids = [] }) {
  const db = getDB();
  if (db.feeding_schedule.some((s) => s.feed_time === feed_time)) throw new Error('Sudah ada jadwal di jam ini.');
  const row = { id: Date.now(), device_ids: device_ids || [], feed_time, is_active: true };
  db.feeding_schedule.push(row);
  return delay({ ...row });
}

export async function updateSchedule(id, patch) {
  const db = getDB();
  const row = db.feeding_schedule.find((s) => s.id === id);
  if (!row) throw new Error('Jadwal tidak ditemukan.');
  Object.assign(row, patch);
  return delay({ ...row });
}

export async function deleteSchedule(id) {
  const db = getDB();
  db.feeding_schedule = db.feeding_schedule.filter((s) => s.id !== id);
  return delay(true);
}

export async function getFeedings(device_id, { days = 7 } = {}) {
  const from = Date.now() - days * DAY;
  return delay(classifiedFor(device_id).filter((f) => new Date(f.scheduled_at).getTime() >= from).reverse());
}

export const getBaseline = async (device_id) => delay(currentBaseline(classifiedFor(device_id)), 20);

export async function getNotifications(device_id) {
  const db = getDB();
  const pet = petFor(device_id);
  const dev = deviceFor(device_id);
  const v = viewFor(dev, feedingsFor(device_id), scheduleRows());
  return delay(buildNotifications({ pet, dev: v, classified: classifiedFor(device_id), readIds: readIds() }), 120);
}

export async function updatePet(device_id, patch) {
  const db = getDB();
  const pet = petFor(device_id);
  if (!pet) throw new Error('Pet belum terdaftar.');
  Object.assign(pet, patch);
  return delay(pet);
}
export async function deletePet(device_id) {
  const db = getDB();
  const pet = petFor(device_id);
  if (!pet) throw new Error('Pet belum terdaftar.');
  try { localStorage.removeItem(photoKey(device_id)); } catch { /* storage diblokir */ }
  db.pets = db.pets.filter((p) => p.id !== pet.id);
  db.feedings = db.feedings.filter((f) => f.device_id !== device_id);
  return delay(true, 200);
}

export async function uploadPetPhoto(device_id, blob) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Gagal membaca foto.'));
    r.readAsDataURL(blob);
  });
  try { localStorage.setItem(photoKey(device_id), dataUrl); } catch { /* penuh/diblokir: foto hilang saat refresh */ }
  petFor(device_id).photo_url = dataUrl;
  return delay({ photo_url: dataUrl, warnings: [] }, 300);
}

export async function removePetPhoto(device_id) {
  try { localStorage.removeItem(photoKey(device_id)); } catch { /* storage diblokir */ }
  petFor(device_id).photo_url = null;
  return delay(true, 100);
}

export async function markRefilled(device_id) {
  const db = getDB();
  const dev = deviceFor(device_id);
  dev.hopper_refilled_at = new Date().toISOString();
  dev.hopper_level_pct = 100;
  dev.hopper_read_at = dev.hopper_refilled_at;
  return delay(viewFor(dev, feedingsFor(device_id), scheduleRows()));
}

export async function updateDeviceName(device_id, name) {
  const dev = deviceFor(device_id);
  if (!dev) throw new Error('Perangkat tidak ditemukan.');
  dev.name = name;
  return delay(viewFor(dev, feedingsFor(device_id), scheduleRows()));
}

// NOTE: mock in-memory, NON-atomic (bukan path produksi) — real path = RPC public.unpair_device (atomik)
export async function unpairDevice(device_id) {
  const db = getDB();
  const dev = deviceFor(device_id);
  if (!dev) throw new Error('Perangkat tidak ditemukan.');
  const pet = petFor(device_id);
  const feedings = feedingsFor(device_id);
  const linkedSchedules = db.feeding_schedule.filter((s) => s.device_ids.includes(device_id)).map((s) => ({ ...s }));
  db.device_archive = db.device_archive || [];
  db.device_archive.push({
    id: db.device_archive.length + 1,
    device_id: dev.id,
    archived_by: db.users[0].id,
    archived_at: new Date().toISOString(),
    snapshot: {
      device_id: dev.id, device_name: dev.name,
      pet: pet ? { ...pet } : null,
      feedings: [...feedings],
      feeding_schedule: linkedSchedules.map((s) => ({ ...s })),
      telemetry: {
        bowl_weight_g: dev.bowl_weight_g, bowl_read_at: dev.bowl_read_at,
        hopper_level_pct: dev.hopper_level_pct, hopper_read_at: dev.hopper_read_at,
        last_seen_at: dev.last_seen_at, paired_at: dev.paired_at,
      },
    },
  });
  db.feedings = db.feedings.filter((f) => f.device_id !== device_id);
  db.pets = db.pets.filter((p) => p.device_id !== device_id);
  db.feeding_schedule = db.feeding_schedule
    .map((s) => ({ ...s, device_ids: s.device_ids.filter((id) => id !== device_id) }))
    .filter((s) => s.device_ids.length);
  dev.user_id = null;
  dev.paired_at = null;
  dev.bowl_weight_g = null;
  dev.bowl_read_at = null;
  dev.hopper_level_pct = null;
  dev.hopper_read_at = null;
  dev.last_seen_at = null;
  dev.pairing_code = ('UNPAIR-' + Math.random().toString(36).slice(2, 10).toUpperCase()).slice(0, 10);
  const api_key = 'pf_live_' + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return delay({ ok: true, pairing_code: dev.pairing_code, api_key });
}

export async function regenerateApiKey(device_id) {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return delay('pf_live_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''), 400);
}

export async function claimDevice(pairing_code) {
  const db = getDB();
  const dev = db.devices.find((d) => d.pairing_code.toUpperCase() === pairing_code.trim().toUpperCase() && !d.user_id);
  if (!dev) throw new Error('Kode pairing tidak cocok.');
  dev.user_id = db.users[0].id;
  dev.paired_at = new Date().toISOString();
  dev.pairing_code = ('CLAIM-' + Math.random().toString(36).slice(2, 10).toUpperCase()).slice(0, 10);
  if (!db.pets.some((p) => p.device_id === dev.id)) {
    db.pets.push({ id: Date.now(), device_id: dev.id, name: 'Pet', watch_pct: 15, moderate_pct: 30, urgent_pct: 50, moderate_session: 2, photo_url: null });
  }
  const api_key = 'pf_live_' + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return delay({ device_id: dev.id, device_name: dev.name, pairing_code: dev.pairing_code, api_key });
}

export async function markNotificationRead(id) { addReadIds([id]); return delay(true, 20); };
export async function markAllRead(ids) { addReadIds(ids); return delay(true, 20); };

/** Realtime mock: berat bowl bergetar sedikit tiap 5 detik (noise load cell). */
export function subscribe(cb) {
  const t = setInterval(() => {
    const dev = getDB().devices[0];
    const noise = (Math.random() - 0.5) * 0.6;
    const w = Math.max(0, Math.round(((dev.bowl_weight_g ?? 0) + noise) * 10) / 10);
    dev.bowl_read_at = new Date().toISOString();
    cb({ type: 'bowl_weight', device_id: dev.id, value: w, at: dev.bowl_read_at });
  }, 5000);
  return () => clearInterval(t);
}
export async function createPairToken() {
  const token = String(Math.floor(100000 + Math.random() * 900000));
  return { token, expires_at: new Date(Date.now() + 600000).toISOString(), ttl_seconds: 600 };
}
