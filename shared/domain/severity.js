/* =========================================================
   Klasifikasi severity nafsu makan.
   Dipakai di frontend untuk preview threshold; logika yang sama ada di
   database sebagai fungsi SQL reclassify_feedings() (database/schema.sql).

   Definisi:
     consumed_pct = (dispensed_g - leftover_g) / dispensed_g * 100
     baseline     = rata-rata consumed_pct dari N sesi terakhir yang
                    berstatus 'normal' (sesi abnormal tidak ikut, supaya
                    baseline tidak ikut turun saat kucing sedang sakit)
     drop_pct     = (baseline - consumed_pct) / baseline * 100

   Aturan (memakai kolom tabel pets):
     drop >= urgent_pct                                            -> urgent
     drop >= moderate_pct selama >= moderate_session sesi beruntun -> moderate
     drop >= watch_pct                                             -> watch
     selain itu                                                    -> normal
   ========================================================= */
export const BASELINE_WINDOW = 10;

/**
 * Hitung status untuk seluruh daftar feedings (urut kronologis, lama -> baru).
 * Mengembalikan array baru: tiap item ditambah consumed_pct, baseline_pct, drop_pct, status.
 *
 * keepStatus: true → status TIDAK dihitung ulang, tapi diambil dari kolom `status` di DB
 * (status yang sudah tercatat adalah sumber kebenaran; threshold baru hanya berlaku untuk
 * sesi baru). Angka consumed/baseline/drop tetap dihitung untuk ditampilkan.
 */
export function classifyAll(feedings, pet, { keepStatus = false } = {}) {
  const sorted = [...feedings].sort(
    (a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at) || (a.id ?? 0) - (b.id ?? 0)
  );
  const normalHistory = [];
  let moderateStreak = 0;

  return sorted.map((f) => {
    if (f.leftover_g == null) {
      return { ...f, consumed_pct: null, baseline_pct: null, drop_pct: null, status: 'pending' };
    }
    // Samakan dengan reclassify_feedings(): dispensed_g <= 0 dilewati tanpa pembagian.
    if (!(Number(f.dispensed_g) > 0)) {
      const status = keepStatus && f.status ? f.status : 'normal';
      return { ...f, consumed_pct: null, baseline_pct: null, drop_pct: null, status };
    }
    const consumed = Math.max(0, (f.dispensed_g - f.leftover_g) / f.dispensed_g) * 100;

    const window = normalHistory.slice(-BASELINE_WINDOW);
    const baseline = window.length >= 3
      ? window.reduce((s, v) => s + v, 0) / window.length
      : null;

    let status = 'normal';
    let drop = null;
    if (baseline) {
      drop = Math.max(0, ((baseline - consumed) / baseline) * 100);
      moderateStreak = drop >= pet.moderate_pct ? moderateStreak + 1 : 0;

      if (drop >= pet.urgent_pct) status = 'urgent';
      else if (moderateStreak >= pet.moderate_session) status = 'moderate';
      else if (drop >= pet.watch_pct) status = 'watch';
    }
    if (keepStatus && f.status) status = f.status;
    const persisted = keepStatus && f.baseline_pct != null;
    const outBaseline = persisted ? Number(f.baseline_pct) : baseline;
    const outDrop = persisted ? (f.drop_pct != null ? Number(f.drop_pct) : null) : drop;

    if (status === 'normal') normalHistory.push(consumed);
    return { ...f, consumed_pct: consumed, baseline_pct: outBaseline, drop_pct: outDrop, status };
  });
}

export function currentBaseline(classified) {
  const normals = classified.filter((f) => f.status === 'normal' && f.consumed_pct != null).slice(-BASELINE_WINDOW);
  if (normals.length < 3) return null;
  return normals.reduce((s, f) => s + f.consumed_pct, 0) / normals.length;
}

export const SEVERITY_META = {
  normal:   { label: 'Normal',   desc: 'Nafsu makan sesuai baseline' },
  watch:    { label: 'Ringan',   desc: 'Sedikit turun dari biasanya' },
  moderate: { label: 'Sedang',   desc: 'Turun konsisten beberapa sesi' },
  urgent:   { label: 'Parah',    desc: 'Turun drastis, cek kondisi kucing' },
  pending:  { label: 'Dipantau', desc: 'Menunggu pembacaan sisa makanan' },
};
