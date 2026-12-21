// POST /api/device/unpair  body: { device_id }  (user login)
// Cabut perangkat dari akun ini. RESET penuh melalui RPC atomik
// `public.unpair_device` (lihat database/migrate-device-archive.sql):
//   - kunci baris device (FOR UPDATE) + ownership check
//   - snapshot (pets + feedings + feeding_schedule + telemetri) → device_archive
//   - hapus pets/feedings/feeding_schedule + telemetri direset
//   - API key di-rotate + pairing_code baru (tidak dikembalikan ke eks-owner)
//   - user_id = null (belum terhubung)
// Semua proses terjadi dalam SATU transaction Postgres; error di tengah = rollback
// penuh, jadi tidak ada state setengah dan retry tidak menggandakan arsip.
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { checkNetworkError, fail, handle, json, readJson, requireId } from '@/backend/http';

export const POST = handle(async (req) => {
  const user = await getCurrentUser(req);
  const { device_id } = await readJson(req);
  const id = requireId(device_id);

  const db = getServiceClient();
  const { data, error } = await db.rpc('unpair_device', { p_user_id: user.id, p_device_id: id });
  if (error) {
    if (error.message && error.message.includes('device_not_found')) {
      fail('Perangkat tidak ditemukan.', 404);
    }
    checkNetworkError(error);
  }
  // Hapus foto best-effort via Storage API — SQL tak boleh DELETE storage.objects (trigger Supabase)
  const marker = '/storage/v1/object/public/pet-photos/';
  const url = data && data.photo_url;
  const at = url ? url.indexOf(marker) : -1;
  if (at >= 0) {
    const name = decodeURIComponent(url.slice(at + marker.length).split('?')[0]);
    const { error: rmErr } = await db.storage.from('pet-photos').remove([name]);
    if (rmErr) console.error('unpair: gagal hapus foto:', rmErr.message);
  }
  return json({ ok: true });
});
