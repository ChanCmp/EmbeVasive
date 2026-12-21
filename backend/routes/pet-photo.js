// POST   /api/pet/photo?device_id=N  body: JPEG mentah (Content-Type: image/jpeg, maks 1 MB)
//        → simpan di bucket pet-photos, isi pets.photo_url, hapus foto lama
// DELETE /api/pet/photo?device_id=N  → hapus file + pets.photo_url = null
import { getCurrentUser, getCurrentPet, getServiceClient } from '@/backend/supabase';
import { checkNetworkError, fail, handle, json, requireId } from '@/backend/http';
import { ownedDeviceOrFail, PET_PHOTO_BUCKET, q, removePetPhoto } from '@/backend/data';

const MAX_BYTES = 1024 * 1024;

async function petForDevice(user, req) {
  const id = requireId(new URL(req.url).searchParams.get('device_id'));
  await ownedDeviceOrFail(user.id, id);
  const pet = await getCurrentPet(id);
  if (!pet) fail('Pet belum terdaftar.', 404);
  return pet;
}

export const POST = handle(async (req) => {
  const user = await getCurrentUser(req);
  const pet = await petForDevice(user, req);
  if (!(req.headers.get('content-type') || '').startsWith('image/jpeg')) {
    fail('Foto harus dikirim sebagai JPEG (Content-Type: image/jpeg).', 415);
  }
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared && declared > MAX_BYTES) fail('Ukuran foto maksimal 1 MB.', 413);
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length) fail('File foto kosong.');
  if (buf.length > MAX_BYTES) fail('Ukuran foto maksimal 1 MB setelah dikompres.', 413);
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) fail('File bukan JPEG yang valid.', 415);
  const db = getServiceClient();
  const path = `pet-${pet.id}-${Date.now()}.jpg`;

  const up = await db.storage.from(PET_PHOTO_BUCKET).upload(path, buf, { contentType: 'image/jpeg', upsert: false });
  if (up.error) checkNetworkError(up.error);
  const { data: pub } = db.storage.from(PET_PHOTO_BUCKET).getPublicUrl(path);

  const { data, error } = await db.from('pets').update({ photo_url: pub.publicUrl }).eq('id', pet.id).select().single();
  if (error) {
    await db.storage.from(PET_PHOTO_BUCKET).remove([path]); // jangan tinggalkan file yatim
    checkNetworkError(error);
  }
  const removed = await removePetPhoto(pet.photo_url, db, 'foto lama');
  return json({ photo_url: data.photo_url, warnings: removed ? [] : ['Foto lama gagal dihapus di bucket — hapus manual dari Supabase Storage.'] }, 201);
});

export const DELETE = handle(async (req) => {
  const user = await getCurrentUser(req);
  const pet = await petForDevice(user, req);
  await q(getServiceClient().from('pets').update({ photo_url: null }).eq('id', pet.id));
  const removed = await removePetPhoto(pet.photo_url, undefined, 'foto lama');
  return json({ ok: true, warnings: removed ? [] : ['Foto lama gagal dihapus di bucket — hapus manual dari Supabase Storage.'] });
});
