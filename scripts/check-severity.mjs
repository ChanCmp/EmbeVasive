#!/usr/bin/env node
/* Tes independen untuk shared/domain/severity.js.
   Pasangannya: reclassify_feedings() di database/schema.sql — kalau logic
   berbeda, laporan severity di frontend tidak akan sinkron dengan DB.
   Jalankan: npm test
   Catatan: script ini TIDAK menjalankan SQL (tidak ada Postgres di dev env).
   Indexinya adalah input deterministik, bukan mock komplit. */
import { classifyAll, currentBaseline } from '../shared/domain/severity.js';

let failed = 0;
const assert = (cond, msg) => {
  if (!cond) { console.error('✗', msg); failed++; }
};

const pet = { watch_pct: 15, moderate_pct: 30, urgent_pct: 50, moderate_session: 2 };

const mk = (id, consumed) => {
  const dispensed_g = 100;
  return {
    id,
    dispensed_g,
    leftover_g: Math.round(dispensed_g * (1 - consumed / 100) * 10) / 10,
    scheduled_at: new Date(Date.UTC(2026, 10, 28, 7, 0, 0) + id * 3600_000).toISOString(),
    status: 'normal',
  };
};

// s1..s10: konsumsi 90,90,90,90,80,70,70,60,60,30 (kronologis)
const values = [90, 90, 90, 90, 80, 70, 70, 60, 60, 30];
const classified = classifyAll(values.map((c, i) => mk(i + 1, c)), pet);

const expected = ['normal', 'normal', 'normal', 'normal', 'normal', 'watch', 'watch', 'watch', 'moderate', 'urgent'];
for (let i = 0; i < classified.length; i++) {
  assert(classified[i].status === expected[i],
    `sesi ${i + 1} (consumed ${values[i]}%): ekspektasi '${expected[i]}', dapat '${classified[i].status}'`);
}

// baseline konsistensi: normalHistory = s1..s5 (90,90,90,90,80) → 88
const baseline = currentBaseline(classified);
assert(Math.abs(baseline - 88) < 0.01, `currentBaseline: ekspektasi 88, dapat ${baseline}`);

// pending: leftover null
const pending = classifyAll([{ id: 99, dispensed_g: 100, leftover_g: null, scheduled_at: classified[0].scheduled_at, status: 'pending' }], pet);
assert(pending[0].status === 'pending', `pending: ekspektasi 'pending', dapat '${pending[0].status}'`);

// keepStatus: status DB dipakai apa adanya (override computed)
const kept = classifyAll([{ ...mk(100, 70), status: 'urgent' }], pet, { keepStatus: true });
assert(kept[0].status === 'urgent', `keepStatus: ekspektasi 'urgent', dapat '${kept[0].status}'`);

// consumed 0% tanpa history: baseline null → drop null → status normal (tanpa baseline, tak bisa di-urgent)
const zero = classifyAll([{ id: 101, dispensed_g: 100, leftover_g: 100, scheduled_at: classified[0].scheduled_at, status: 'normal' }], pet);
assert(zero[0].status === 'normal' && zero[0].drop_pct == null, `consumed 0% tanpa history: ekspektasi 'normal' (drop null), dapat ${zero[0].status}`);

// dispensed_g = 0: sesi di-skip (tanpa pembagian) — parity dengan SQL `dispensed_g <= 0`
const zeroDisp = classifyAll([{ id: 102, dispensed_g: 0, leftover_g: 0, scheduled_at: classified[0].scheduled_at, status: 'normal' }], pet);
assert(zeroDisp[0].status === 'normal', `dispensed_g=0: ekspektasi 'normal' (skip), dapat '${zeroDisp[0].status}'`);

// M17: currentBaseline dengan <3 sesi normal → null (bukan angka)
const few = classifyAll(values.slice(0, 2).map((c, i) => mk(i + 1, c)), pet);
assert(currentBaseline(few) === null, `currentBaseline <3 normal: ekspektasi null, dapat ${currentBaseline(few)}`);

// derive.js smoke: deviceView fallback hopper_refilled_at → paired_at (M20);
// buildNotifications tidak melempar dan id notifikasi membawa dev.id (M27).
import { deviceView, buildNotifications } from '../shared/domain/derive.js';
const dev = { id: 7, paired_at: '2026-12-01T00:00:00Z', hopper_refilled_at: null, hopper_level_pct: null };
const dv = deviceView(dev, [{ scheduled_at: '2026-12-02T00:00:00Z', dispensed_g: 30 }]);
assert(dv && dv.id === 7, 'deviceView: ekspektasi object dengan id 7');
const notifs = buildNotifications({ pet: { id: 1, name: 'Mochi' }, dev, classified: [], readIds: new Set() });
assert(Array.isArray(notifs), 'buildNotifications: ekspektasi array');
for (const n of notifs) {
  assert(String(n.id).includes('7'), `notif id membawa dev.id: ${n.id}`);
}


// next-feed.js smoke: jadwal aktif terdekat di zona WIB (+07:00), inactive diabaikan.
import { nextFeeding } from '../shared/domain/next-feed.js';
const nowMs = Date.UTC(2026, 11, 21, 1, 0, 0); // 08:00 WIB
assert(nextFeeding([], nowMs) === null, 'nextFeeding([]): ekspektasi null');
const nf = nextFeeding([
  { feed_time: '07:30', is_active: true },
  { feed_time: '09:00', is_active: false },
  { feed_time: '12:00', is_active: true },
], nowMs);
assert(nf && nf.feed_time === '12:00', `nextFeeding: ekspektasi '12:00', dapat '${nf?.feed_time}'`);

// i18n.js smoke: sevLabel & localizeNotif untuk 'id' dan 'en'.
import { sevLabel, localizeNotif } from '../frontend/utils/i18n.js';
assert(sevLabel('watch', 'id') === 'Ringan', `sevLabel(watch, id): dapat '${sevLabel('watch', 'id')}'`);
assert(sevLabel('watch', 'en') === 'Mild', `sevLabel(watch, en): dapat '${sevLabel('watch', 'en')}'`);
const offNotif = { id: 'offline-1', kind: 'offline', title: 'Perangkat offline', desc: 'Lokal' };
assert(localizeNotif(offNotif, 'id').title === 'Perangkat offline', 'localizeNotif(id): harus tidak berubah');
assert(localizeNotif(offNotif, 'en').title === 'Device offline', 'localizeNotif(en): ekspektasi Device offline');
if (failed === 0) {
  console.log(`✓ severity.js OK — ${classified.length} sesi klasifikasi sesuai ekspektasi (baseline ${baseline.toFixed(1)}%)`);
} else {
  console.error(`✗ ${failed} test gagal`);
  process.exit(1);
}
