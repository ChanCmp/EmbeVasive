// PATCH  /api/schedules/[id]  body: { feed_time?: "HH:MM", is_active?: boolean, device_ids?: [id, ...] }
// DELETE /api/schedules/[id]  (riwayat makan tetap ada, feedings.schedule_id → NULL)
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { checkNetworkError, fail, handle, json, PG, readJson, requireDeviceIds, requireId, requireTime } from '@/backend/http';
import { assertOwnedDevices, q, replaceScheduleDeviceLinks, userSchedulesWithLinks } from '@/backend/data';

async function ownedScheduleOrFail(userId, id) {
  const s = await q(getServiceClient()
    .from('feeding_schedule').select('id').eq('id', id).eq('user_id', userId).maybeSingle());
  if (!s) fail('Jadwal tidak ditemukan.', 404);
  return s;
}

export const PATCH = handle(async (req, ctx) => {
  const user = await getCurrentUser(req);
  const id = requireId((await ctx.params).id);
  const body = await readJson(req);
  if (Object.keys(body).length === 0) fail('Tidak ada perubahan yang dikirim.');

  const patch = {};
  if (body.feed_time !== undefined) patch.feed_time = requireTime(body.feed_time);
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean') fail('is_active harus true atau false.');
    patch.is_active = body.is_active;
  }
  const hasLinks = body.device_ids !== undefined;
  let deviceIds = null;
  if (hasLinks) {
    deviceIds = requireDeviceIds(body.device_ids);
  }
  if (!Object.keys(patch).length && !hasLinks) fail('Tidak ada perubahan yang dikirim.');

  if (Object.keys(patch).length) {
    await ownedScheduleOrFail(user.id, id);
    if (hasLinks) await assertOwnedDevices(user.id, deviceIds);
  }

  const db = getServiceClient();
  if (Object.keys(patch).length) {
    const { error } = await db.from('feeding_schedule').update(patch).eq('id', id).eq('user_id', user.id);
    if (error) {
      if (error.code === PG.UNIQUE) fail('Sudah ada jadwal di jam ini.', 409);
      checkNetworkError(error);
    }
  }
  if (hasLinks) await replaceScheduleDeviceLinks(user.id, id, deviceIds);

  const schedules = await userSchedulesWithLinks(user.id);
  const s = schedules.find((x) => x.id === id);
  return json(s);
});

export const DELETE = handle(async (req, ctx) => {
  const user = await getCurrentUser(req);
  const id = requireId((await ctx.params).id);
  // feedings.schedule_id → NULL lewat on delete set null
  const deleted = await q(getServiceClient()
    .from('feeding_schedule').delete().eq('id', id).eq('user_id', user.id).select('id').maybeSingle());
  if (!deleted) fail('Jadwal tidak ditemukan.', 404);
  return json({ ok: true });
});
