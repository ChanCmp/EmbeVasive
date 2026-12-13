// POST /api/device/api-key  body: { device_id } → buat API key alat baru.
// Hanya hash SHA-256 yang disimpan; key asli dikembalikan SEKALI ke browser.
import { createHash, randomBytes } from 'node:crypto';
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { handle, json, readJson, requireId } from '@/backend/http';
import { ownedDeviceOrFail, q } from '@/backend/data';

export const POST = handle(async (req) => {
  const user = await getCurrentUser(req);
  const { device_id } = await readJson(req);
  const id = requireId(device_id);
  const dev = await ownedDeviceOrFail(user.id, id);

  const apiKey = 'pf_live_' + randomBytes(20).toString('hex');
  const hash = createHash('sha256').update(apiKey).digest('hex');

  await q(getServiceClient().from('devices').update({ api_key_hash: hash }).eq('id', dev.id));
  return json({ api_key: apiKey }, 201);
});
