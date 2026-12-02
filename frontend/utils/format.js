// Helper format angka & waktu (mendukung locale ID & EN)

const safeDate = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

const toLocale = (lang) => (lang === 'en' ? 'en-US' : 'id-ID');

export const fmtNum = (n, d = 0, lang = 'id') =>
  n == null ? '—' : Number(n).toLocaleString(toLocale(lang), { maximumFractionDigits: d, minimumFractionDigits: d });

export const fmtTime = (iso) => {
  const d = safeDate(iso);
  return d ? d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':') : '—';
};

export const fmtDate = (iso, lang = 'id') => {
  const d = safeDate(iso);
  return d ? d.toLocaleDateString(toLocale(lang), { weekday: 'short', day: 'numeric', month: 'short' }) : '—';
};

export const fmtDateLong = (iso, lang = 'id') => {
  const d = safeDate(iso);
  return d ? d.toLocaleDateString(toLocale(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—';
};

/**
 * Timezone device: feeder pakai WIB (UTC+7, tanpa DST). Perhitungan "hari ini / besok"
 * pakai zone ini, bukan zona browser — supaya jadwal alat & tampilan sinkron walau
 * user di zona lain. Tidak membutuhkan Intl dependency.
 */
const DEVICE_OFFSET_HOURS = 7;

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

export function timeAgo(iso, lang = 'id') {
  const d = safeDate(iso);
  if (!d) return '—';
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (lang === 'en') {
    if (s < 60) return `${Math.max(s, 1)}s ago`;
    const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
    return `${Math.round(h / 24)}d ago`;
  }
  if (s < 60) return `${Math.max(s, 1)} detik lalu`;
  const m = Math.round(s / 60); if (m < 60) return `${m} menit lalu`;
  const h = Math.round(m / 60); if (h < 24) return `${h} jam lalu`;
  return `${Math.round(h / 24)} hari lalu`;
}

export function untilText(date, lang = 'id') {
  const mins = Math.max(1, Math.round((date - Date.now()) / 60000));
  const h = Math.floor(mins / 60), m = mins % 60;
  if (lang === 'en') return h ? `in ${h}h ${m}m` : `in ${m}m`;
  return h ? `dalam ${h} jam ${m} menit` : `dalam ${m} menit`;
}

export { nextFeeding } from '@/shared/domain/next-feed';

export function greeting(date = new Date(), lang = 'id') {
  const h = date.getHours();
  if (lang === 'en') return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 19 ? 'Selamat sore' : 'Selamat malam';
}
