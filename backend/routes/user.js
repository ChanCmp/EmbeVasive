// GET /api/user → user yang login { id, email, devices: [{ id, name }] }
import { getCurrentUser, getUserDevices } from '@/backend/supabase';
import { handle, json } from '@/backend/http';

export const GET = handle(async (req) => {
  const user = await getCurrentUser(req);
  const devices = await getUserDevices(user.id);
  return json({ id: user.id, email: user.email, devices: devices.map((d) => ({ id: d.id, name: d.name })) });
});
