/* Perhitungan "jadwal selanjutnya" — shared antara backend & browser.
   Timezone device: feeder pakai WIB (UTC+7, tanpa DST). */
const DEVICE_OFFSET_HOURS = 7;
const DEVICE_OFFSET_STR = '+07:00';

function deviceWallClock(now) {
  const shifted = new Date(now + DEVICE_OFFSET_HOURS * 3600 * 1000);
  return {
    dateStr: shifted.toISOString().slice(0, 10),
    mins: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/**
 * Jadwal aktif terdekat (hari ini atau besok — zone device WIB).
 * @param schedules [{ feed_time, is_active, ... }]  (jam & is_active wajib)
 * @param now Date.now() ms
 * @returns { feed_time, at, ... } | null
 */
export function nextFeeding(schedules, now = Date.now()) {
  const active = schedules.filter((s) => s.is_active);
  if (!active.length) return null;
  const { dateStr, mins } = deviceWallClock(now);
  return active.map((s) => {
    const [h, m] = s.feed_time.split(':').map(Number);
    const cand = h * 60 + m;
    const deltaDays = cand > mins ? 0 : 1;
    const base = new Date(dateStr + 'T00:00:00Z');
    base.setUTCDate(base.getUTCDate() + deltaDays);
    const ds = base.toISOString().slice(0, 10);
    const at = new Date(`${ds}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00${DEVICE_OFFSET_STR}`);
    return { ...s, at };
  }).sort((a, b) => a.at - b.at)[0];
}
