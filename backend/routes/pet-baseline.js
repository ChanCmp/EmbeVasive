// GET /api/pet/baseline?device_id=N → { baseline_pct } rata-rata % dimakan dari sesi normal terakhir (null bila belum cukup data)
import { getCurrentPet, getCurrentUser } from '@/backend/supabase';
import { handle, json, requireId } from '@/backend/http';
import { classifiedFeedings, ownedDeviceOrFail } from '@/backend/data';
import { currentBaseline } from '@/shared/domain/severity';

export const GET = handle(async (req) => {
  const user = await getCurrentUser(req);
  const id = requireId(new URL(req.url).searchParams.get('device_id'));
  await ownedDeviceOrFail(user.id, id);
  const pet = await getCurrentPet(id);
  if (!pet) return json({ baseline_pct: null });
  return json({ baseline_pct: currentBaseline(await classifiedFeedings(pet, 7)) });
});
