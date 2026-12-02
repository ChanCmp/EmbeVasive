// POST /api/device/claim  body: { pairing_code }
//   Klaim perangkat lewat kode pairing. Saat klaim:
//   - perangkat dihubungkan ke user (user_id + paired_at)
//   - pairing_code DIREGENERASI (kode lama tidak berlaku lagi)
//   - api_key DI-rotate; key asli hanya dikembalikan SEKALI (hanya hash disimpan)
//   - 404 bila kode tidak ditemukan atau perangkat sudah diklaim oleh orang lain
//     (keberadaan perangkat tidak bocor)
import { createHash, randomBytes } from 'node:crypto';
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { fail, handle, json, readJson, requireCode } from '@/backend/http';

const CODE_RE = /^[A-Z0-9-]{4,32}$/;
function newCode() {
  return 'FEED-' + randomBytes(6).toString('hex').toUpperCase().slice(0, 8);
}

export const POST = handle(async (req) => {
  const user = await getCurrentUser(req);
  const body = await readJson(req);
  const code = requireCode(body.pairing_code);

  const db = getServiceClient();
  const { data: device, error } = await db.from('devices')
    .select('id, name, pairing_code, user_id')
    .eq('pairing_code', code)
    .maybeSingle();
  if (error) throw error;
  if (!device) fail('Kode pairing tidak ditemukan.', 404);

  if (device.user_id === user.id) return json({ device_id: device.id });
  if (device.user_id) fail('Kode pairing tidak ditemukan.', 404);

  // pet default bila perangkat baru (feeder selalu butuh pet untuk dipantau)
  const { data: existingPet } = await db.from('pets').select('id').eq('device_id', device.id).maybeSingle();
  if (!existingPet) {
    await db.from('pets').insert({ device_id: device.id, name: 'Pet' });
  }

  const newApiKey = 'pf_live_' + randomBytes(20).toString('hex');
  const newHash = createHash('sha256').update(newApiKey).digest('hex');
  const newCode_ = newCode();
  const { error: updateError } = await db.from('devices')
    .update({
      user_id: user.id,
      paired_at: new Date().toISOString(),
      api_key_hash: newHash,
      pairing_code: newCode_,
      // kode pairing lama langsung tidak berlaku (tersimpan di row devices saja)
    })
    .eq('id', device.id);
  if (updateError) throw updateError;

  return json({ device_id: device.id, device_name: device.name, pairing_code: newCode_, api_key: newApiKey }, 201);
});
