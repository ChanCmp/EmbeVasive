# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Pemilik kucing pribadi di rumah — rumah kosong 07.00–18.00, kucing rentan sakit, pola makan manual tidak teratur. Pekerjaan yang mereka lakukan: jadwalkan makan, pantau apakah kucing sampai mengonsumsi makanan, dapatkan peringatan bertingkat saat nafsu makan turun, dan lihat riwayat/stok makanan.

## Product Purpose

PawFeeder membuat makan terjadwal dan terpantau untuk kucing tanpa pemilik perlu memantau terus-terusan. Bergerak dari "menunggu untuk tahu kucing mau makan atau tidak" menjadi "dapat peringatan dini saat nafsu makan turun". Keberhasilan = pemilik kucing tahu dalam waktu singkat apakah kucing makan normal atau berubah, dan kapan perlu intervensi.

## Positioning

Mekanisme yang membuat produk ini tidak bisa ditiru produk lain: porsi terjadwal → device menimbang dispensed dan sisa → server membandingkan dengan baseline 10 sesi normal terakhir → severity bertingkat (ringan/sedang/parah) dengan threshold per-pet. Bukan sekedar feeder atau timer — ini pendamping pantau kesehatan kucing berbasis observasi nyata.

## Operating Context

- Device: ESP32 + load cell (HX711) + servo + RTC (DS3231) + ultrasonic sensor; WiFi STA; captive-portal provisioning (AP mode, open AP, prototype-only).
- Dashboard web (Next.js 16.4.6 + React 19 + Supabase + PostgreSQL): login, dashboard, riwayat, jadwal, notifikasi, profil pet, perangkat (claim/unpair/ganti kunci).
- Multi-device (1 user → banyak perangkat) setelah 2026-12-01: jadwal per-user + join schedule_device, ownership checks di semua route user-side.
- Bahasa UI + docs: Indonesia.
- Dokumentasi hidup: plan.md (tracker progres) + arch.md (kontrak teknis/flow).

## Capabilities and Constraints

- Backend: Next.js Route Handlers (22 verb handlers / 17 paths): devices, pets, feedings, schedules, notifications, reads. RLS: SELECT milik sendiri. Device auth: `X-Device-Key` (hash disimpan, key sekali dikembalikan).
- RPC atomic `unpair_device(p_user_id, p_device_id)`: satu transaction, arsip durable di device_archive.
- Mock e2e (NEXT_PUBLIC_USE_MOCK=true, in-memory): login → claim → dashboard → switcher → device 2 — terverifikasi via browser di localhost:3000.
- Honest constraint: firmware demo DI-flash ke COM3 dan terverifikasi parsial — RTC hidup (timestamp advance), WiFi/NTP terverifikasi (`RTC set` via `n`), captive-portal provision flow berhasil menurut user (SSID `Negronet pelan` di-submit → success page). Tapi: HC-SR04 tidak terpasang (no echo); HX711 module status unknown/not-ready (bukan bukti kekurangan sensor); sensor tidak pernah terkirim ke backend; feeding cycle belum ada; calibrasi (REF_WEIGHT_G 45.6 vs deck 25.1g) belum terverifikasi fisik.
- DB migrations 2026-12-01 (migrate-multi-device.sql + migrate-device-archive.sql) belum dijalankan di Supabase sungguhan.

## Brand Commitments

- Bahasa Indonesia di UI dan dokumentasi (plan.md, arch.md).
- Honest verification policy: jangan pernah klaim firmware/hardware/device bekerja tanpa bukti eksekusi (compile ≠ flash ≠ boot ≠ sensors working). Tidak ada klaim belum terverifikasi.
- Kop: "Jangan pernah klaim e2e penuh tanpa DB sungguhan".

## Evidence on Hand

- Repo: arch.md (kontrak teknis + Phase 5-6), plan.md (tracker progres + blocker, 2026-12-01), database/schema.sql + seed.sql (2 perangkat demo: Mochi & Kopi, kode FEED-DEMO-01/02), backend routes (22 verb handlers), firmware/demo/demo.cpp + provision/provision.cpp.
- Mock e2e terverifikasi via browser (localhost:3000, 2026-12-01): login, claim, switcher, device 2 render.
- Absen/belum: Supabase e2e belum; hardware belum; feeding cycle belum ada; seed/demo data tidak mewakili device asli.

## Product Principles

1. Honesty over polish — tidak ada klaim e2e penuh tanpa eksekusi nyata; jangan pernah tulis "sudah jalan" tanpa verifikasi.
2. Appetite over portion — baseline + tiered warnings lebih penting daripada sekedar "timer feed".
3. Operability — alur sesederhana mungkin untuk pemilik kucing yang sibuk (malas setup, ingin tahu "kucing mau makan?" tanpa ribet).
4. Privacy by ownership — semua route user-side scope device_id + ownership check; device key sekali dikembalikan, tidak dipersist.
5. Multi-device — 1 user bisa punya banyak perangkat (bukan 1:1).

## Accessibility & Inclusion

Tidak ada persyaratan accessibility khusus yang dikonfirmasi oleh user. Tidak ada klaim hasil audit accessibility — ini bukan fitur yang dibuktikan.
