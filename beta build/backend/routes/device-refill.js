// POST /api/device/refill  body: { device_id } → hopper dianggap penuh lagi (sensor ultrasonik belum terpasang)
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { handle, json, readJson, requireId } from '@/backend/http';
import { ownedDeviceOrFail } from '@/backend/data';

export const POST = handle(async (req) => {
  const user = await getCurrentUser(req);
  const { device_id } = await readJson(req);
  const id = requireId(device_id);
  const dev = await ownedDeviceOrFail(user.id, id);

  const now = new Date().toISOString();
  const { data, error } = await getServiceClient()
    .from('devices')
    .update({ hopper_refilled_at: now, hopper_level_pct: 100, hopper_read_at: now })
    .eq('id', dev.id)
    .select('id, hopper_refilled_at, hopper_level_pct, hopper_read_at')
    .single();
  if (error) throw error;
  return json(data);
});
