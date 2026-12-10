// GET  /api/schedules  → semua jadwal (jam) milik user, urut jam; tiap item punya device_ids (join)
// POST /api/schedules  body: { feed_time: "HH:MM", device_ids?: [id, ...] } → jadwal baru (aktif)
//   device_ids divalidasi ownership — semua device harus milik user yang login.
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { fail, handle, json, PG, readJson, requireTime } from '@/backend/http';
import { normalizeSchedule } from '@/shared/domain/derive';
import { assertOwnedDevices, replaceScheduleDeviceLinks, userSchedulesWithLinks } from '@/backend/data';

export const GET = handle(async (req) => {
  const user = await getCurrentUser(req);
  return json(await userSchedulesWithLinks(user.id));
});

export const POST = handle(async (req) => {
  const user = await getCurrentUser(req);
  const body = await readJson(req);
  const feed_time = requireTime(body.feed_time);

  let deviceIds = [];
  if (body.device_ids !== undefined) {
    if (!Array.isArray(body.device_ids) || !body.device_ids.every((v) => Number.isInteger(Number(v)) && Number(v) > 0)) {
      fail('device_ids harus array integer positif.');
    }
    deviceIds = body.device_ids.map(Number);
  }

  await assertOwnedDevices(user.id, deviceIds);

  const db = getServiceClient();
  const { data, error } = await db.from('feeding_schedule')
    .insert({ user_id: user.id, feed_time, is_active: true })
    .select()
    .single();
  if (error) {
    if (error.code === PG.UNIQUE) fail('Sudah ada jadwal di jam ini.', 409);
    throw error;
  }
  if (deviceIds.length) await replaceScheduleDeviceLinks(user.id, data.id, deviceIds);
  const schedules = await userSchedulesWithLinks(user.id);
  return json(schedules.find((s) => s.id === data.id) || normalizeSchedule(data), 201);
});
