/* Implementasi data ASLI — semua baca & tulis lewat Route Handlers di app/api
   (backend memakai service role + validasi). Browser hanya memakai Supabase
   langsung untuk login dan Realtime (anon key, RLS hanya mengizinkan SELECT data milik sendiri). */
import { getBrowserClient } from '@/frontend/supabase';
import { readStoredLang } from '@/frontend/utils/i18n';
import { addReadIds, readIds } from '@/frontend/utils/read-state';

const sb = () => getBrowserClient();

async function call(method, url, body) {
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
  const { data: { session } } = await sb().auth.getSession();
  const headers = {};
  if (session) headers.Authorization = `Bearer ${session.access_token}`;
  if (body !== undefined) headers['Content-Type'] = isBlob ? 'image/jpeg' : 'application/json';
  const en = readStoredLang() === 'en';
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : isBlob ? body : JSON.stringify(body),
    });
  } catch {
    throw new Error(en
      ? 'Cannot connect to server. Check your connection and try again.'
      : 'Tidak bisa terhubung ke server. Periksa koneksi lalu coba lagi.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* respon tanpa body */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || (en ? `Request failed (HTTP ${res.status}).` : `Permintaan gagal (HTTP ${res.status}).`));
    err.status = res.status; // 401 → AppShell mengarahkan ke /login
    throw err;
  }
  return data;
}

// ------------------------------------------------------------------ login
export async function signIn(email, password) {
  const { error } = await sb().auth.signInWithPassword({ email, password });
  if (error) throw error;
}
/** true = langsung masuk; false = perlu konfirmasi email dulu (opsi "Confirm email" di Supabase aktif). */
export async function signUp(email, password) {
  const { data, error } = await sb().auth.signUp({ email, password });
  if (error) throw error;
  return !!data.session;
}
export const signOut = () => sb().auth.signOut();
export async function changePassword(email, currentPassword, newPassword, lang = readStoredLang()) {
  const en = lang === 'en';
  const { error: signInError } = await sb().auth.signInWithPassword({ email, password: currentPassword });
  if (signInError) throw new Error(en ? 'Current password is incorrect.' : 'Password saat ini salah.');
  const { error: updateError } = await sb().auth.updateUser({ password: newPassword });
  if (updateError) throw new Error((en ? 'Failed to change password: ' : 'Gagal mengganti password: ') + updateError.message);
}

// ------------------------------------------------------------------ baca
export const getSession = () => call('GET', '/api/user');
export const getDevice = (device_id) => call('GET', `/api/devices/${encodeURIComponent(device_id)}`);
export const getPet = (device_id) => call('GET', `/api/pet?device_id=${encodeURIComponent(device_id)}`);
export const getSchedules = () => call('GET', '/api/schedules');
export const getFeedings = (device_id, { days = 7 } = {}) => call('GET', `/api/feedings?device_id=${encodeURIComponent(device_id)}&days=${encodeURIComponent(days)}`);
export const getBaseline = async (device_id) => (await call('GET', `/api/pet/baseline?device_id=${encodeURIComponent(device_id)}`)).baseline_pct;
export const getNotifications = async (device_id) => {
  const read = readIds();
  return (await call('GET', `/api/notifications?device_id=${encodeURIComponent(device_id)}`)).map((n) => ({ ...n, read: read.has(n.id) }));
};

// ------------------------------------------------------------------ tulis
export const addSchedule = ({ feed_time, device_ids }) => call('POST', '/api/schedules', { feed_time, device_ids });
export const updateSchedule = (id, patch) => call('PATCH', `/api/schedules/${encodeURIComponent(id)}`, patch);
export const deleteSchedule = (id) => call('DELETE', `/api/schedules/${encodeURIComponent(id)}`);
export const updatePet = (device_id, patch) => call('PATCH', '/api/pet', { device_id, ...patch });
export const deletePet = (device_id) => call('DELETE', `/api/pet?device_id=${encodeURIComponent(device_id)}`);
export const uploadPetPhoto = async (device_id, blob) => await call('POST', `/api/pet/photo?device_id=${encodeURIComponent(device_id)}`, blob);
export const removePetPhoto = (device_id) => call('DELETE', `/api/pet/photo?device_id=${encodeURIComponent(device_id)}`);
export const markRefilled = (device_id) => call('POST', '/api/device/refill', { device_id });
export const updateDeviceName = (device_id, name) => call('PATCH', `/api/devices/${encodeURIComponent(device_id)}`, { name });
export const unpairDevice = (device_id) => call('POST', '/api/device/unpair', { device_id });
export const regenerateApiKey = async (device_id) => (await call('POST', '/api/device/api-key', { device_id })).api_key;

// status dibaca tetap di browser (belum ada kolom/tabel di DB)
export const markNotificationRead = async (id) => { addReadIds([id]); return true; };
export const markAllRead = async (ids) => { addReadIds(ids); return true; };

// ------------------------------------------------------------------ realtime
/** Ada perubahan di feedings/devices (dari alat atau tab lain) → minta halaman memuat ulang. */
export function subscribe(cb) {
  const channel = sb()
    .channel('petfeeder-dashboard')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'feedings' }, () => cb({ type: 'refresh', table: 'feedings' }))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'devices' }, () => cb({ type: 'refresh', table: 'devices' }))
    .subscribe();
  return () => { sb().removeChannel(channel); };
}
export const createPairToken = () => call('POST', '/api/device/pair-token', {});
