// GET   /api/devices/[id]  → satu perangkat milik user (data turunan lengkap)
// PATCH /api/devices/[id]  body: { name }  → ganti nama
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { fail, handle, json, readJson, requireId, requireText } from '@/backend/http';
import { deviceWithPetView, ownedDeviceOrFail } from '@/backend/data';

export const GET = handle(async (req, ctx) => {
  const user = await getCurrentUser(req);
  const id = requireId((await ctx.params).id);
  await ownedDeviceOrFail(user.id, id);
  const { dev } = await deviceWithPetView(user.id, id);
  return json(dev);
});

export const PATCH = handle(async (req, ctx) => {
  const user = await getCurrentUser(req);
  const id = requireId((await ctx.params).id);
  const body = await readJson(req);
  const name = requireText(body.name, 'Nama perangkat');

  const dev = await ownedDeviceOrFail(user.id, id);
  const { data, error } = await getServiceClient()
    .from('devices').update({ name }).eq('id', dev.id).select('id, name').single();
  if (error) throw error;
  return json(data);
});
