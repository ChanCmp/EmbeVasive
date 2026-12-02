// Helper format angka & waktu (locale Indonesia)

const safeDate = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const fmtNum = (n, d = 0) =>
  n == null ? '—' : Number(n).toLocaleString('id-ID', { maximumFractionDigits: d, minimumFractionDigits: d });

export const fmtTime = (iso) => {
  const d = safeDate(iso);
  return d ? d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':') : '—';
};

export const fmtDate = (iso) => {
  const d = safeDate(iso);
  return d ? d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }) : '—';
};

export const fmtDateLong = (iso) => {
  const d = safeDate(iso);
  return d ? d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—';
};

/**
 * Timezone device: feeder pakai WIB (UTC+7, tanpa DST). Perhitungan "hari ini / besok"
 * pakai zone ini, bukan zona browser — supaya jadwal alat & tampilan sinkron walau
 * user di zona lain. Tidak membutuhkan Intl dependency.
 */
const DEVICE_OFFSET_HOURS = 7;
const DEVICE_OFFSET_STR = '+07:00';

/** Tanggal kalender di zone device, mis. "2026-11-28". null bila invalid. */
export function deviceDateStr(iso) {
  const d = safeDate(iso);
  if (!d) return null;
  return new Date(d.getTime() + DEVICE_OFFSET_HOURS * 3600 * 1000).toISOString().slice(0, 10);
}


export const sameDay = (a, b) => {
  const da = deviceDateStr(a), db = deviceDateStr(b);
  return da && db ? da === db : false;
};

export function timeAgo(iso) {
  const d = safeDate(iso);
  if (!d) return '—';
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return `${Math.max(s, 1)} detik lalu`;
  const m = Math.round(s / 60); if (m < 60) return `${m} menit lalu`;
  const h = Math.round(m / 60); if (h < 24) return `${h} jam lalu`;
  return `${Math.round(h / 24)} hari lalu`;
}


export function untilText(date) {
  const mins = Math.max(1, Math.round((date - Date.now()) / 60000));
  const h = Math.floor(mins / 60), m = mins % 60;
  return h ? `dalam ${h} jam ${m} menit` : `dalam ${m} menit`;
}

export { nextFeeding } from '@/shared/domain/next-feed';

export function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 19 ? 'Selamat sore' : 'Selamat malam';
}
