// GET   /api/pet?device_id=N  → data pet milik perangkat
// PATCH /api/pet  body: { device_id, name, watch_pct, moderate_pct, urgent_pct, moderate_session }
// DELETE /api/pet?device_id=N  → hapus profil pet beserta foto; riwayat feedings hilang (cascade)
// Threshold baru hanya berlaku untuk sesi makan berikutnya — status lama tidak dihitung ulang.
import { getCurrentUser, getCurrentPet, getServiceClient } from '@/backend/supabase';
import { fail, handle, json, readJson, requireId, requireInt, requireText } from '@/backend/http';
import { ownedDeviceOrFail } from '@/backend/data';

function deviceIdFromParams(req) {
  const raw = new URL(req.url).searchParams.get('device_id');
  return requireId(raw);
}
const BUCKET = 'pet-photos';

/** URL publik → path file di bucket (null jika bukan file dari bucket ini). */
function storagePath(url) {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = url ? url.indexOf(marker) : -1;
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length).split('?')[0]);
}

async function removePhotoFile(url) {
  const path = storagePath(url);
  if (!path) return true; // URL bukan dari bucket kita — tak perlu dihapus
  const { error } = await getServiceClient().storage.from(BUCKET).remove([path]);
  if (error) {
    console.warn('[api] gagal hapus foto pet', path, error.message);
    return false;
  }
  return true;
}

// DELETE /api/pet?device_id=N  → hapus profil pet beserta foto; riwayat makan hilang (cascade); perangkat tetap terhubung
export const DELETE = handle(async (req) => {
  const user = await getCurrentUser(req);
  const id = deviceIdFromParams(req);
  await ownedDeviceOrFail(user.id, id);

  const pet = await getCurrentPet(id);
  if (!pet) fail('Pet belum terdaftar.', 404);

  const { error } = await getServiceClient().from('pets').delete().eq('id', pet.id);
  if (error) throw error;

  const warnings = [];
  if (pet.photo_url && !(await removePhotoFile(pet.photo_url))) {
    warnings.push('Foto pet gagal dihapus di bucket — hapus manual dari Supabase Storage.');
  }
  return json({ ok: true, warnings });
});

export const GET = handle(async (req) => {
  const user = await getCurrentUser(req);
  const id = deviceIdFromParams(req);
  await ownedDeviceOrFail(user.id, id);
  const pet = await getCurrentPet(id);
  if (!pet) return json(null);
  return json(pet);
});

export const PATCH = handle(async (req) => {
  const user = await getCurrentUser(req);
  const body = await readJson(req);
  const id = requireId(body.device_id);
  await ownedDeviceOrFail(user.id, id);

  const pet = await getCurrentPet(id);
  const patch = {
    name: requireText(body.name, 'Nama pet'),
    watch_pct: requireInt(body.watch_pct ?? (pet ? pet.watch_pct : 15), 'Threshold Ringan', 1, 100),
    moderate_pct: requireInt(body.moderate_pct ?? (pet ? pet.moderate_pct : 30), 'Threshold Sedang', 1, 100),
    urgent_pct: requireInt(body.urgent_pct ?? (pet ? pet.urgent_pct : 50), 'Threshold Parah', 1, 100),
    moderate_session: requireInt(body.moderate_session ?? (pet ? pet.moderate_session : 2), 'Sesi beruntun', 1, 10),
  };
  if (!(patch.watch_pct < patch.moderate_pct && patch.moderate_pct < patch.urgent_pct)) {
    fail('Urutan harus: Ringan < Sedang < Parah.');
  }

  const db = getServiceClient();
  if (!pet) {
    const { data, error } = await db
      .from('pets').insert({ device_id: id, ...patch }).select().single();
    if (error) throw error;
    return json(data, 201);
  }

  const { data, error } = await db
    .from('pets').update(patch).eq('id', pet.id).select().single();
  if (error) throw error;
  return json(data);
});
