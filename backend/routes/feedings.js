// GET /api/feedings?device_id=N&days=7 → sesi makan N hari terakhir (terbaru dulu),
//     tiap item + consumed_pct, baseline_pct, drop_pct. days: 1–90, default 7.
import { getCurrentPet, getCurrentUser } from '@/backend/supabase';
import { fail, handle, json, requireId } from '@/backend/http';
import { classifiedFeedings, ownedDeviceOrFail } from '@/backend/data';

const DAY = 86400000;

export const GET = handle(async (req) => {
  const user = await getCurrentUser(req);
  const params = new URL(req.url).searchParams;
  const id = requireId(params.get('device_id'));
  const raw = params.get('days');
  const days = raw == null ? 7 : Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > 90) fail('days harus bilangan bulat 1–90.');
  await ownedDeviceOrFail(user.id, id);
  const pet = await getCurrentPet(id);
  if (!pet) return json([]);

  const from = Date.now() - days * DAY;
  const rows = (await classifiedFeedings(pet, days))
    .filter((f) => new Date(f.scheduled_at).getTime() >= from)
    .reverse();
  return json(rows);
});
