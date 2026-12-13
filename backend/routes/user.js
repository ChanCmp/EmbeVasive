// GET /api/user → user yang login { id, email, devices: [{ id, name }] }
import { getCurrentUser, getUserDevices, getServiceClient } from '@/backend/supabase';
import { handle, json } from '@/backend/http';
import { q } from '@/backend/data';

export const GET = handle(async (req) => {
  const user = await getCurrentUser(req);
  const devices = await getUserDevices(user.id);
  // Satu query pets untuk semua device (hindari N+1 fetch per device di frontend).
  const ids = devices.map((d) => d.id);
  const petNames = {};
  if (ids.length) {
    const pets = await q(getServiceClient()
      .from('pets').select('device_id,name').in('device_id', ids));
    (pets || []).forEach((p) => { petNames[p.device_id] = p.name; });
  }
  return json({ id: user.id, email: user.email, devices: devices.map((d) => ({ id: d.id, name: d.name, pet_name: petNames[d.id] ?? null })) });
});
