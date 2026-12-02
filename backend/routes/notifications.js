// GET /api/notifications?device_id=N → notifikasi turunan (nafsu makan, stok, offline), terbaru dulu.
// Status "sudah dibaca" belum ada di DB → ditandai di browser (frontend/utils/read-state.js).
import { getCurrentUser } from '@/backend/supabase';
import { handle, json, requireId } from '@/backend/http';
import { classifiedFeedings, deviceWithPetView } from '@/backend/data';
import { buildNotifications } from '@/shared/domain/derive';

export const GET = handle(async (req) => {
  const user = await getCurrentUser(req);
  const id = requireId(new URL(req.url).searchParams.get('device_id'));
  const { dev, pet } = await deviceWithPetView(user.id, id, { requirePet: false });
  const classified = pet ? await classifiedFeedings(pet, 7) : [];
  const items = buildNotifications({ pet, dev, classified, readIds: new Set() });
  return json(items.map(({ read, ...n }) => n));
});
