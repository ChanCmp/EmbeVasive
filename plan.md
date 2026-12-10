# PawFeeder — Plan & Analisis

> Diperbarui: 2026-11-28. Semua klaim di file ini sudah dikoreksi setelah inspeksi langsung kode + PDF + JSON. Jangan dipakai sebagai dokumentasi final sebelum diverifikasi ulang.

## 1. Ringkasan proyek

PawFeeder: automatic pet feeder berbasis ESP32 — jadwal makan, timbang dispensed/leftover, klasifikasi nafsu makan, dashboard untuk pemilik kucing.

**Stack**: Next.js 16 + React 19 + Supabase (Postgres/Realtime/Storage) + `server-only`. JavaScript/JSX. Firmware C++ (Arduino/ESP32).

**Arsitektur**:
```
app/(dashboard)/  → 6 halaman (Ringkasan, Riwayat, Jadwal, Notifikasi, Pet, Perangkat)
app/login/        → login Supabase Auth
app/api/*         → stub 2 baris, re-export dari backend/routes/*
backend/          → logika route (service role key, server-only)
shared/domain/    → logika turunan (severity, deviceView, buildNotifications)
frontend/         → komponen UI, data layer (api-mock/api-supabase), utils
database/         → schema.sql + seed.sql (Supabase Postgres + PL/pgSQL)
firmware/         → ESP32 demo/net-test/hardware (bukan bagian app)
```

**Data flow**: browser → `frontend/data/api-supabase.js` (fetch `/api/*` + Bearer token) → Route Handler → service role key → Supabase. Baca realtime: anon key + RLS (SELECT milik sendiri) + `postgres_changes` channel. Mode mock: `NEXT_PUBLIC_USE_MOCK=true` → `api-mock.js`.

**Backend** (16 route):
- `supabase.js` — service client singleton, `getCurrentUser`, `getCurrentDevice`, `getCurrentPet`
- `data.js` — `q()` (network error → 503), `deviceOrFail`, `petOrFail`, `feedingsSince`, `classifiedFeedings`, `deviceWithStock`
- `http.js` — `handle()` wrapper, `readJson`, validasi (`requireTime/Int/Number/Text/Id`)
- `device-auth.js` — `X-Device-Key` → SHA-256 → cocokkan `api_key_hash`, update `last_seen_at`

**Frontend**:
- `AppShell.js` — context provider (toast/refresh/version/live/photo), sidebar+mobile nav, tema (auto/light/dark), badge notifikasi, redirect `/login` bila 401, `ConnectDeviceView` bila user belum punya perangkat
- `hooks.js` — `useData`, `useAction`
- `ui.js` — SevBadge, Topbar, DeviceChip, NotifItem, PetPhoto, Loading/LoadError
- `BarChart.js` — SVG batang % dimakan + baseline + tooltip
- Views: Dashboard, History, Schedule, Notifications, Pet, Device, Login, ConnectDevice

**Domain** (`shared/domain/`):
- `severity.js` — consumed_pct, baseline (rata-rata 10 sesi normal, min 3), drop_pct, status (urgent/moderate/watch/normal), `classifyAll` (keepStatus → pakai status DB), `currentBaseline`
- `derive.js` — `deviceView` (stok hopper, est pct, days_left, online = last_seen < 3 menit), `buildNotifications` (appetite/stock/offline)

**Database**: users (id = auth.users), devices (user_id nullable = belum diklaim, api_key_hash unique), pets (1:1 dengan devices), feeding_schedule (unique device+jam), feedings (unique device+scheduled_at). RLS: SELECT milik sendiri. Storage bucket `pet-photos` publik. Seed: 2 perangkat demo (Mochi & Kopi), riwayat 21 hari.

**Firmware**: `demo.cpp` (tare/calibrate/NTP), `hardware.cpp` (HC-SR04), `net_test.cpp` (heartbeat + schedules, `setInsecure()`). Tidak ada build system, tidak ada feeding cycle.

## 2. Flaws codebase (terverifikasi, urut critical → harmless)

### Critical
1. ✅ **Claim flow pakai pairing_code acak** (bukan ID berurutan) — `backend/routes/device-claim.js`, `schema.sql`, `seed.sql`, `mock-data.js`, `api-mock.js`, `ConnectDeviceView.js` — DONE 2026-11-28: devices.pairing_code (default PG random, unique), claim endpoint menerima { pairing_code }.
2. ✅ **Foto upload baca body penuh sebelum cek ukuran** — DONE 2026-11-28: Content-Length pre-check (hanya bila header ada/valid; body aktual tetap dicek setelah arrayBuffer) — `backend/routes/pet-photo.js`.
3. ✅ **Severity logic dobel tanpa test** — DONE 2026-11-28: scripts/check-severity.mjs (npm test) — `shared/domain/severity.js` vs `reclassify_feedings()` di `schema.sql`. Dua implementasi harus identik; tidak ada test menjaga sinkron. Perubahan threshold tanpa update SQL diam-diam membuat preview berbeda dari status tersimpan.
4. ✅ **`schema.sql` destruktif** — DONE 2026-11-28: guard app.allow_drop + migrate-pairing-code.sql (belum terverifikasi di Postgres) — `drop table ... cascade` + `seed.sql` `truncate`. Satu klik "Run" di SQL Editor = data hilang. Perlu guard/migrasi aman, bukan "konfirmasi" saja.

### Sedang
5. ✅ **`scheduled_at` masa depan tidak ditolak** — DONE 2026-11-28: di tolak dengan toleransi 5 menit untuk clock drift — `backend/routes/device-feedings.js`.
6. ✅ **`days_left` dihitung dari rata-rata 7 hari** — DONE 2026-11-28: dailyUse = sum / rentang aktual (bukan 7 hari tetap) — `shared/domain/derive.js`. days_left sekarang konservatif (1.75 hari untuk 2 sesi 2 hari, bukan ~6).
7. ✅ **User `null` (error non-401) dirender sebagai dashboard** — DONE 2026-11-28: sekarang menampilkan kartu error dengan tombol reload — `AppShell.js`.
8. ✅ **Null `last_seen_at`/`hopper_refilled_at` → tanggal 1970** — DONE 2026-11-28: timeAgo/fmtDate/fmtDateLong/fmtTime/sameDay sekarang null/invalid-safe → `—`/false — `frontend/utils/format.js`.
9. ✅ **Firmware `setInsecure()`** — DONE 2026-11-28 (komentar DEMO ONLY + prod instruction added). Masih terbuka: production harus verifikasi TLS (setPeer / fingerprint).
10. ✅ **Bounds UI vs backend tidak sinkron** — DONE 2026-11-28: slider threshold kini 1–100 (match `requireInt(1,100)` backend). moderate_session 1–10 sudah sinkron (klaim 1–6 itu keliru). `PetView.js`.
11. ✅ **Timezone mismatch** — DONE 2026-11-28: `sameDay`/`nextFeeding` sekarang memakai zone device WIB (fixed UTC+7, tanpa DST), bukan zona browser — `format.js`.
12. Notifikasi "dibaca" disimpan di localStorage — `read-state.js`. Tidak sinkron antar perangkat/tab, hilang saat clear storage. Design MVP yang wajar, bukan status global.
13. ✅ **`removeOld` gagal hanya `console.warn`** — DONE 2026-11-28: response POST sekarang membawa `warnings[]`; AppShell toast-nya bila ada (mis. 'Foto lama gagal dihapus'). `pet-photo.js` + `api-mock.js` + `api-supabase.js` + `AppShell.js`.

### Harmless
14. Dead CSS — `.auth-hero`, `.logo` di `globals.css` tidak dipakai di `LoginView`.
15. BarChart `STATUS_VAR[r.status]` — status pending/baru akan menghasilkan `var(--undefined)` (pending tidak masuk caller sekarang, tapi rentan saat status baru ditambah).
16. Tidak ada test otomatis/CI — `package.json` hanya `dev/build/start`.
17. `.env.example` merujuk `docs/SETUP.md` yang tidak ada.
18. Key demo di repo — OK untuk demo, jangan sebagai template produksi.

## 3. Perpasive PPT.pdf (16 slide) — ringkasan

- Judul — PawFeeder, tim: Chandra Firdaus / Marchel Raikonnen / Muhammad Syafa Adha Handri Suhandi
- Problem & solusi — pemberi makan biasa tidak tahu makanan dimakan; solusi ESP32 + load cell + servo + RTC + ultrasonik + dashboard
- Nilai IoT — pengukuran (load cell), personal baseline (rata-rata 10 sesi normal), ber-tingkat (Normal/Ringan/Sedang/Parah), jarak jauh (dashboard), kendali jadwal, riwayat & tren
- Etika/non-teknis/lingkungan — bukan alat diagnosis; threshold 15/30/50 belum divalidasi dokter hewan; data bisa mengungkap kapan rumah kosong; biaya & kebersihan bowl; limbah elektronik; makanan tak dimakan terbuang
- Arsitektur — Alat → Backend (Next.js Route Handlers di Vercel) → Database (Supabase) → Dashboard; alat & dashboard tidak menulis DB langsung
- Proses 1 sesi makan — timbang bowl → dispense (servo) → timbang dispensed_g → tunggu 30 menit → timbang leftover_g → klasifikasi di database
- API "half REST" (20 operasi) — schedules, feedings, pet, device, notifications, user; alat memakai `X-Device-Key`
- Status — backend 20 operasi + validasi + auth alat sudah jalan; login + RLS per pengguna, notifikasi ke device, dashboard 6 halaman, koneksi alat nyata, validasi threshold dengan dokter hewan — masih belum
  - **Koreksi**: slide lebih lama dari kode — kode memang sudah punya login Supabase Auth + 6 halaman terhubung.

## 4. EMBEDDED.pdf (15 slide) — ringkasan

- 1 Judul — Cat Feeder, tim: Handri Suhandi / Muhammad Syafa Adha / Marchel Raikonnen / Chandra Firdaus
- 2 PERMASALAHAN — riset Mumsnet (dry-food, porsi manual vs free-feeding, kelebihan berat) & Substack (menimbang porsi, kucing dulu makan sedikit akibat sakit → obesitas); kondisi saat ini: rumah kosong 07.00–18.00, kucing rentan sakit, pola makan manual tidak teratur; solusi: feeder ESP32 → porsi terjadwal, sisa ditimbang, server bandingkan dengan baseline, peringatan bertingkat
- 3 FUNGSI SISTEM — jadwal pakan (servo buka gerbang sebentar, load cell timbang sebelum & sesudah), pemantauan sisa (30 menit → leftover_g → sinyal nafsu makan, tidak ubah porsi berikutnya), level hopper (HC-SR04 → persen isi, ≤25% = rendah), monitoring (Wi-Fi HTTPS+token → database → Watch/Moderate/Urgent → notifikasi; offline → simpan & kirim ulang, jadwal tetap jalan, peringatan tertunda)
- 4 PEMBAGIAN HW & SW — DS3231 (±2ppm), HX711 (sebaran ≈0,3g, offset ≈0,85g), HC-SR04 (error ≤0,5cm, sebaran ≈1cm, filter di SW murah), servo MG996R (arus stall >2A), dispense (SW), baseline (rata-rata 10 sesi normal, Watch ≥15%, Moderate ≥30% 2 sesi berturut, Urgent ≥50%, dipicu backend), offline (SW, data simpan & kirim ulang)
- 5 DESAIN SISTEM — diagram ESP32 + load cell 1kg + HX711 + HC-SR04 + RTC DS3231 + servo MG996R + charger 5V ≥2A + breakout USB-C + rail 5V + kapasitor 1000µF 16V + server (database+backend), PWM 50 Hz, ECHO lewat pembagi 1k/2k, I2C SDA 21/SCL 22
- 6 LIST KOMPONEN — tabel 8 komponen (ESP32, load cell 1kg+HX711, HC-SR04, RTC DS3231, servo MG996R, breakout USB-C + charger 5V ≥2A, kapasitor 1000µF 16V, resistor 1k+2k)
- 7 HARDWARE SCHEMATIC — gambar schematic (teks PDF tidak menangkap detail; lihat JSON di bagian 6)
- 8 MODUL SOFTWARE — tabel 11 modul (Config, Scale, Hopper Level, Clock, Dispenser, Storage, Network, API Client, Scheduler, Feeding Cycle, Main Loop)
- 9 LIBRARY & ALASAN PARTISI — tabel 10 library (secrets.h, HX711, pulseIn/digitalWrite, Wire+RTClib, NTP, ESP32Servo, Preferences, WiFi.h, HTTPClient+WiFiClientSecure, Serial) + 3 alasan pemecahan (satu modul per perangkat; kredensial terpisah dari logika; jaringan/penyimpanan terpisah dari feeding cycle)
- 10 SOFTWARE DIAGRAM — diagram modular (teks PDF tidak menangkap gambar; lihat JSON di bagian 6)
- 11 MODUL HARDWARE — divider
- 12 MODUL 1: HC-SR04 — Pin VCC 5V, TRIG GPIO5, ECHO lewat 1kΩ→GPIO18 + 2kΩ→GND (5V→≈3,3V); pulsa 10µs → burst 40kHz; pulseIn(); [Rencana] median 20 bacaan → persen isi 0–100%; testing: banding penggaris 5/10/15cm → 5,06/10,36/15,50cm (error ≤0,5cm, sebaran ≈1cm); [Rencana] uji 20–60cm + kalibrasi 0%/100% dengan kibble
- 13 MODUL 2: RTC DS3231 — SDA GPIO21, SCL GPIO22, VCC 3V3; master I2C, slave 0x68; waktu BCD di register, RTClib konversi; lostPower() flag oscillator-stop; modifikasi: sinkron NTP hanya saat kehilangan daya; testing: set waktu NTP baca Serial Monitor, cabut USB lalu colok lagi waktu tetap jalan; [Rencana] ukur drift vs NTP (±2ppm)
- 14 MODUL 3: LOAD CELL — DT GPIO25, SCK GPIO26, VCC 3V3; kabel merah E+/hitam E−/putih A−/hijau A+; sinyal milivolt → HX711 24-bit; testing: kalibrasi beban acuan 25,1g → baca 24,9–25,2g; kosong terbaca 0,7–1,0g pada mount sementara
- 15 TERIMA KASIH — closing

## 5. JSON files (`reference/EMBEDDED/`)

### `hardware_schematic.graph.json` — netlist bipartite
- 9 komponen: U4 ESP32-DEVKITC-V2 (38 pin, 13 dipakai), U3 USB-BREAKOUT, J1 HC-SR04, R1 1kΩ, R2 2kΩ, U2 HX711 (10 pin), P1 load cell (5 pin), U5 DS3231, J2 servo MG996R, C1 kapasitor 1000µF 16V
- 14 net: +5V, 3V3, GND, TRIG, ECHO_5V_raw, ECHO_3V3, HX_SCK, HX_DT, E+, E-, A-, A+, SDA, SCL, SERVO
- Pin map ESP32: G5→TRIG, G13→SERVO, G18→ECHO_3V3, G21→SDA, G22→SCL, G25→HX_DT, G26→HX_SCK
- Derived facts: pembagi ECHO Vout = 5V×2k/3k ≈ 3.33V; level logic (HC-SR04 & servo 5V, HX711/DS3231/ESP32 GPIO 3.3V); semua suplai 5V dari satu sumber (USB breakout VBUS)
- Uncertainties: nomor pin P1 dibaca dari gambar; pin 5 'S' pada P1 dan B+/B- pada HX711 ditandai no-connect

### `software_diagram.graph.json` — directed graph hirarki
- 11 node: main, scheduler, feeding_cycle, clock, scale, dispenser, hopper_level, api_client, config, network, storage
- Edges `contains_call` (solid): main→scheduler/feeding_cycle/network/config; scheduler→clock; feeding_cycle→scale/dispenser/hopper_level/api_client; scale→storage
- Edges `used_by` (putus-putus): config→network/api_client; network→main/api_client; storage→scale/scheduler/api_client
- 2 uncertainties: arah edge Network/Config terhadap MAIN; garis Scale→Storage solid vs teks "dipakai"

## 6. Device spec vs codebase — hubungan

### Critical
1. **Feeding cycle tidak ada di firmware** — app expects `POST /api/device/feedings` + `PATCH /api/device/feedings/[id]` (sisa). `demo.cpp` hanya cetak distance+weight; `net_test.cpp` hanya heartbeat+schedules. Tidak ada servo, tidak ada 30-menit wait, tidak ada leftover read, tidak ada POST. Inti aplikasi tidak bisa dijalankan alat.
2. **Sensor tidak dikirim ke backend** — app expects `bowl_weight_g` + `hopper_level_pct` via `POST /api/device/readings`. `net_test.cpp` kirim body kosong `{}` (heartbeat saja). Dashboard akan tampil bowl/hopper lama/seed, bukan telemetri baru.
3. **Offline queue tidak ada** — deck janji "simpan & kirim ulang saat offline", "unggahan tertunda di flash". Firmware tidak adaStorage queue; gagal → hilang.
4. **Tidak ada flow provisioning device** — device baru didaftarkan via seed SQL manual; user klaim via dashboard. Tidak ada endpoint buat/register device baru, tidak ada mekanisme tampil ID perangkat, tidak ada dokumentasi provisioning.
5. **Power budget mismatch** — slide 4: arus stall MG996R melebihi 2A dan ESP32 bisa brownout; diagram memberi servo+ESP32 dari rail/charger 5V ≥2A yang sama. Perlu supply servo terpisah + common ground, atau cek arus puncak. Jangan kategorikan "match".
   - **Actual board (ditemukan 2026-11-30)**: NodeMCU ESP32 Type C, V1.1.0 (Starlectric/DOID, Shopee). Spec card: 25 digital IO / 6 ADC / 2 DAC / 3 UART / 2 SPI / 3 I2C / 4 MB flash / 520 KB SRAM / 240 MHz / WiFi 802.11 b/g/n/e/i / CP2102 USB2UART / input VIN 7–9V (bukan 5V). CATATAN: spec card = klaim produk Shopee, BUKAN datasheet resmi — harus diverifikasi ke board asli (label VIN + regulator onboard) SEBELUM menetapkan rail/supply. VIN 7–9V vs rail 5V deck = belum ditetapkan; jangan memanggilnya "aman 5V" atau memaksa 9V tanpa verifikasi.
6. **Calibration mismatch** — `demo.cpp` `REF_WEIGHT_G = 45.6`; deck (slide 14) "kalibrasi 25,1 g". Dua angka berbeda — belum diverifikasi ke alat fisik; catatan di demo.cpp (bukan nilai baru).

### Sedang
7. Scheduler/Clock tidak ada — RTC vs jadwal cache, buka servo tepat waktu. Tidak diimplementasi.
8. Dispenser tidak ada — servo MG996R tidak diimplementasi sama sekali.
9. Hopper Level tidak ada — `demo.cpp` cetak distance tapi tidak konversi jarak→persen isi.
10. Storage tidak ada — jadwal cache + pending uploads tidak diimplementasi (hanya calibration di Preferences).
11. API Client tidak ada — `net_test.cpp` kirim JSON tapi tidak parse response, tidak retry saat offline, tidak simpan gagal.
12. Main Loop tidak ada — deck: main loop menjalankan semua modul dengan timer. Tidak diimplementasi.
13. TLS tanpa verifikasi — `net_test.cpp` `setInsecure()`. OK untuk demo, jangan dipakai produksi.
14. Tidak ada path update API key otomatis — dashboard generate key baru (`POST /api/device/api-key`), tapi device harus direprovision manual. Tidak ada mekanisme secure update.
15. Tidak ada library JSON — backend expects JSON; firmware tidak punya ArduinoJson atau parser — response dari `/api/device/schedules` tidak bisa dibaca untuk scheduling.
16. Flash/SRAM/TLS — asumsi belum diukur. 4 MB flash onboard (WROOM) belum diverifikasi dari datasheet; firmware lengkap (WiFi+TLS+NTP+Servo+HX711+JSON+Preferences) ~1–2 MB — asumsi, belum diukur.

### Harmless
17. Tidak ada external flash — onboard flash (asumsi) fit untuk firmware ~1–2 MB. Belum diverifikasi.
18. Power budget — charger ≥2A + kapasitor 1000µF 16V sesuai deck; tapi supply servo terpisah perlu diverifikasi.
19. ECHO divider 1k+2k → 3.33V — sesuai schematic + deck.
20. Servo 50Hz PWM — ESP32Servo handles.
21. NTP sync hanya saat lostPower — sesuai deck.
22. Preferences untuk calibration — sesuai deck.
23. Heartbeat 30 detik — sesuai OFFLINE_AFTER_MS 3 menit.
24. Tidak ada custom domain / database provisioning — bukan flaw codebase, tapi valid untuk deploy.
25. UI template-ish — konsisten tapi tidak kreatif; bukan "soulless" — ada design tokens, dark mode, responsive, aksesibilitas. Tidak perlu redesign sekarang.
26. Codebase struktur — 16 file route adalah idiom App Router; merger ke satu file lebih sulit navigasi. Stub tipis + logika terpisah sudah rapih.
27. REST per-resource — pola Next.js standar, bukan waste. Dashboard load 6 endpoint paralel per render = 6 HTTP request; tradeoff, bukan bug. Agregated endpoint `/api/dashboard` bisa mengurangi client HTTP requests (tapi perlu ukur; bisa tetap banyak query di backend).

## 7. WiFi / koneksi device → user

- Teknis: ESP32 `WIFI_STA` + SSID/password hard-coded dari `secrets.h`. Tidak ada captive portal/BLE/onboarding HP/browser — provisioning user-facing belum ada.
- Device baru didaftarkan via seed SQL manual, bukan flow nyata.
- Dashboard: `/api/user` + RLS untuk baca; `/api/device/claim` untuk klaim.
- API key: dashboard generate key baru (`POST /api/device/api-key`), tapi device harus direprovision manual. Tidak ada mekanisme secure update.
- Notifikasi ke device (HP/PC) tidak ada — slide 2/4 status "notifikasi ke device" masih belum.

## 8. Database provisioning

- Tidak ada persiapan untuk custom domain — main device tidak store log locally, semua kirim ke database cloud.
- Seed pakai SQL manual (`database/seed.sql`), bukan flow nyata.

## 9. Yang sudah dikoreksi/ditolak (jangan diulang)

- "Tiap function via REST boros resource" — tidak benar; pola Next.js standar. Dashboard load 6 endpoint paralel = 6 HTTP request, tradeoff, bukan bug.
- "Tiap function di tree sendiri, seharusnya satu root tree" — tidak benar; merger ke satu file lebih sulit navigasi. Stub tipis + logika terpisah sudah rapih.
- "Codebase terlalu slop" — tidak sepenuhnya; server-only + service role + validasi + domain bersama itu baik. Yang genuinely kurang: no tests, no SETUP.md, duplikasi JS/SQL, dead CSS.
- "userID & API key berantakan" — userID OK (`auth.users.id`); API key OK-ish (SHA-256 hash, key sekali), rotasi tersedia manual dari dashboard (`POST /api/device/api-key`), tidak ada expiry/auto-rotation, dan device harus diprovision ulang dengan key baru.
- "Firmware belum ada untuk provisioning" — benar; tidak ada endpoint buat/register device baru.
- "JS boros vs C/C++" — sebagian benar (backend Node.js lebih tinggi memory), tapi scale app ini (1 pet, beberapa user, 6 endpoint) tidak terpengaruh; firmware sudah C++ (bagian yang butuh efisiensi). Jangan rewrite backend.
- "CSS ganti Tailwind" — Tailwind tidak otomatis menambah bundle (production purge/tree-shaking); CSS saat ini sudah lean; masalahnya estetika, bukan efisiensi. Creative design itu kerja design, bukan ganti framework.
- "Agregated endpoint = 1 DB round-trip" — tidak benar; bisa tetap banyak query di backend; hanya mengurangi client HTTP requests. Perlu ukur.
- "Dashboard bowl selalu —" — salah; telemetri tidak akan ter-update, tapi bisa tampil nilai lama/seed.
- "Flash 4 MB / firmware 1–2 MB / TLS 200 KB" — asumsi, belum diukur.

## 10. Yang belum dikerjakan (top-4 + device)

1. ~~Claim flow → pairing code acak~~ — DONE 2026-11-28
2. ~~Foto upload → cek Content-Length sebelum arrayBuffer~~ — DONE 2026-11-28 (pre-check hanya bila header ada; ukuran aktual dicek setelah arrayBuffer; tidak ada test untuk ini — tidak ada server di environment)
3. ~~Severity dobel → test sinkron JS vs SQL~~ — DONE 2026-11-28 (scripts/check-severity.mjs + npm test; hanya JS, tidak ada Postgres untuk SQL compare)
4. ~~Schema destruktif → migrasi aman / guard, bukan "konfirmasi" saja~~ — DONE 2026-11-28: guard app.allow_drop di schema.sql & seed.sql + database/migrate-pairing-code.sql (idempotent, non-destruktif). Tidak terverifikasi jalan — tidak ada Postgres; schema.sql/migrate tidak bisa ditesjalankan di environment ini.
5. Offline queue firmware → simpan & kirim ulang
6. Feeding cycle firmware → servo + 30 menit wait + leftover read + POST
7. Sensor → kirim bowl_weight_g + hopper_level_pct via `/api/device/readings`
8. Power budget → supply servo terpisah + common ground + cek arus puncak
9. Calibration mismatch → catatan sudah di demo.cpp; nilai belum diverifikasi — tetap terbuka (butuh alat fisik)
10. Provisioning flow → endpoint buat device baru + mekanisme tampil ID + dokumentasi

## 11. State saat ini

- Analisis kode + PDF + JSON selesai
- Flaws: top-4 semua DONE 2026-11-28 (#1 claim, #2 foto Content-Length, #3 severity test, #4 schema guard + migrasi + 6 sedang app 2026-11-28). Sisa sedang firmware: setInsecure komentar (demo-only, tetap perlu prod TLS), timezone → DONE (zone device WIB), calibration mismatch → catatan di demo.cpp (belum diverifikasi).
- Slide 1–4 visual belum terverifikasi (teks PDF OK); slide 7 schematic dan slide 10 diagram adalah gambar, teks PDF tidak menangkap detail — keduanya ada dalam JSON files
- Claim flow (top-4 #1) dikerjakan 2026-11-28: devices.pairing_code, endpoint & frontend claim diubah; mock validation ditambahkan. Top-4 sekarang: #2/#3/#4 dikerjakan 2026-11-28 (foto Content-Length; severity test scripts/check-severity.mjs; schema guard + migrate). Claim e2e belum pernah dijalankan ke DB sungguhan — hanya dinyatakan selesai oleh mock DB load; ada verifikasi eksplisit hanya frontend mock + node parse; DB/claim penuh butuh Supabase + npm install. Jangan arahkan DB lama ke schema.sql — schema.sql DROP CASCADE; DB lama hanya menjalankan migrate-pairing-code.sql (+ seed.sql bila perlu).

- 2026-11-30: **Unpair device ditambahkan — atomik** — `POST /api/device/unpair` dipanggil via RPC `public.unpair_device(p_user_id)` (satu transaction Postgres: ownership check + lock FOR UPDATE → snapshot ke `device_archive` → hapus pets+feeding_schedule (feedings cascade) → telemetri direset → API key di-rotate + pairing_code regenerate → return `{ ok, pairing_code, api_key }` hanya setelah commit; rollback total saat error). Tabel `device_archive` durable (`device_id on delete set null`). wiring api-supabase/api-mock + UI di DeviceView (tombol → modal konfirmasi destructive → modal hasil dengan kode baru + api key baru + salin). DB: index `devices_user_id_key` + tabel `device_archive` di schema.sql + 2 migration (migrate-device-user-unique.sql + migrate-device-archive.sql) — **belum dijalankan ke Supabase**; claim app-layer read-then-update tetap race-prone, DB-level index adalah yang robust. keputusan arsip-vs-reset final: menunggu konfirmasi team.
- 2026-11-30: **ESP32 toolchain terinstal** di tools/ (arduino-cli + esp32:esp32@4.0.0 + ArduinoJson/ESP32Servo/HX711/RTClib). demo.cpp compile ✓ (76% flash / 15% SRAM). **WiFi/NTP sync terverifikasi** — demo.cpp di-flash ke COM3 (hash verified); ketik `n` → `NTP: connecting to Negronet pelan` → `NTP: RTC set`; RTC DS3231 hidup (timestamp advance di monitor). Sensor: HC-SR04 belum terpasang (no echo); HX711 module **status unknown/not-ready** (`is_ready()` false — bukan bukti kekurangan; mungkin power/wiring/DT-readiness; load cell tidak disambungkan oleh user). PlatformIO tidak bisa diinstal (Python hilang di mesin ini). Next.js `npm install next@latest` → 16.4.6 **0 vulnerabilities**; `npm run build` **berhasil**; `npm run dev` berjalan di localhost:3000.
- 2026-11-30: **secrets.h di .gitignore** (dulu tidak di-ignore — risiko kebocoran repo). Firmware **di-flash** ke COM3 (hash verified, hard reset, boot OK); RTC hidup ✓; WiFi/NTP sync terverifikasi ✓ (`RTC set` via `n`). CP2102 = COM3, board-ID **belum terdeteksi** (port-only); HC-SR04 belum terpasang (no echo); HX711 module **status unknown/not-ready** (`is_ready()` false; load cell tidak disambungkan oleh user).
- 2026-11-30: **Provisioning sketch di-flash ke COM3 & portal flow berhasil (user-reported)** — `firmware/provision/provision.cpp` di-upload (hash verified, hard reset). Serial menunjukkan: boot OK, `Entering AP provisioning mode 'PawFeeder-AP'` ✓, DNS wildcard started ✓, `Setup page: http://192.168.4.1` ✓. User konfirmasi via phone: SSID `Negronet pelan` + password submit → success page `Connected!` → AP shutdown → portal tidak lagi accessible. Sketch: credential hanya dipersist setelah STA association terverifikasi (keepAp=true agar AP hidup saat validate); defer exit 1500ms agar success page terbaca; serial `p` = dev-only (no physical reset trigger); open AP prototype-only, NOT release-ready. Tidak terverifikasi post-exit: device tidak pasti berada di STA + NTP — serial print `Connected to WiFi` belum ditangkap dari monitor window selama test. RTC DS3231 **not detected during the provisioning boot** — satu boot observation, bukan bukti permanen (demo boot selesai di session sebelumnya melihat RTC hidup) — `syncFromNtp()` hanya mencoba `rtc.adjust()` diam-diam; print `NTP: RTC set` di sketch tidak menjamin RTC terpasang.
- 2026-11-30: **Mock web flow verified di localhost:3000** — `.env.local` (gitignored) dibuat: `NEXT_PUBLIC_USE_MOCK=true`. Browser-driven (headless Chromium): `/login` render (email/password) → sign-in dengan mock → redirect ke `/` ✓ → dashboard render penuh (pet Mochi, 4 jadwal, bowl 7.7g, stok 22%, notifs 6 unread). `/riwayat` (28 sesi, baseline, tren), `/jadwal` (4 sesi, tambah jadwal modal terbuka), `/notifikasi`, `/pet` render ✓ + **`Simpan perubahan` berhasil diuji** (form submit → `updatePet` (mock) → toast "Profil & threshold disimpan" — nilai default, data tidak berubah) ✓. Toggle jadwal aktif berfungsi (4→3→4, jadwal 07:00 di toggle off lalu on — diterima, state di-restore) ✓. `/perangkat` **rusak** — bug di `DeviceView.js`: `newKey`/`setNewKey` direferensi (line 94/96/99/138) tetapi tidak pernah dideklarasikan → ReferenceError → "This page couldn't load". Dibeneraikan: `const [newKey, setNewKey] = useState(null)` ditambahkan. Setelah fix, `/perangkat` render (stok hopper 22%, bowl, info perangkat, API key, pairing) ✓. Modal rename/regen/unpair render & ditutup tanpa efek (unpair destructive sengaja tidak dipicu; regen key tidak dibuat) ✓. `Tandai dibaca` berfungsi (unread 6→5) ✓. **`Daftar akun baru` (signup) diuji di mock**: form → submit → redirect `/` — **mock `signUp` selalu return true** (bukan flow email-confirm Supabase asli); client-side format-email validation ✓ (message muncul). Flow signup email-confirm asli (`!!data.session` false → "Cek email") **tidak terverifikasi** — butuh Supabase. `.env.local` **bersifat local dev only, tidak di-commit** (gitignored).

- 2026-12-01: **Multi-device (1 user → banyak perangkat) diimplementasi** — backend: `feeding_schedule` sekarang per-user (user_id + feed_time unique) + tabel join `schedule_device` ((schedule_id, device_id) unique, composite FK). `devices_user_id_key` **dihapus** dari schema + migrasi. Claim (POST /api/device/claim) — device milik orang lain → 404; device lama diklaim orang lain → 404; re-claim oleh user yang sama → idempoten ({ device_id }). Setelah klaim baru: pairing_code diregerasi + API key di-rotate + pet default ("Pet") otomatis dibuat (jika pet belum ada). Schedules POST/PATCH menerima `device_ids` (ownership-validated); GET /api/schedules return `device_ids` per schedule. Unpair RPC `unpair_device(p_user_id, p_device_id)` — reset satu device saja (arsip tetap), perangkat lain aman. Pet photo, refill, api-key, feedings, notifications, baseline, pet, device readings, devices — semua route user-side scope `device_id` (query/body). Device baru: GET /api/devices/[id]. Frontend: AppShell gate by devices.length===0 → ConnectDeviceView; device switcher di sidebar (>1 device); device aktif persist di localStorage; semua views pakai deviceId; ScheduleView tambah modal memilih device-device; DeviceView bisa claim perangkat baru (modal inline). Next.js build berhasil (next 16.4.6); mock e2e di localhost:3000 verified (claim → 2 device → switcher → device 2 render). Backend+DB **belum teruji ke Supabase** — butuh project + migrate-multi-device.sql + migrate-device-archive.sql (berbarengan) dijalankan di DB.
  **Caveat jujur mock**: mock DB in-memory — full navigation (`/` reload) reset mock data (claim hilang, dashboard kembali ke device 1 seed). Dalam satu sesi aktif, claim → switcher → device 2 terverifikasi login → claim → switcher → device 2 render. Backend/DB sungguhan belum teruji (butuh Supabase + 2 migrasi).

- 2026-12-01: **Hard delete profil pet + rotate profil aktif + ganti password real** — (1) Backend `DELETE /api/pet?device_id=N`: ownership check → pet lookup → foto bucket dihapus (warnings jika fail) → `pets` di-delete (feedings cascade via FK) → `{ ok, warnings }`. Route diexport di app/api/pet/route.js. Frontend deletePet (api-supabase + api-mock: hapus pet row, cascade feedings, hapus foto lokal). PetView: tombol hapus profil → deletePet — warning modal diperbarui (foto/threshold/riwayat hilang permanen; perangkat tetap terhubung). (2) Rotate profil di Menu Utama berputar hanya perangkat dengan pet bernama (profiles) — blank card hanya saat 0 profil; perangkat aktif tanpa pet → auto-switch ke profil pertama (main menu selalu tampilkan profil valid). FullFlipCard di-update; dead PetBandFlip dihapus. (3) Foto profil pet per-device di mock (petfeeder.petPhoto.<deviceId>). (4) Ganti password di account dropdown jadi real (verifikasi password saat ini via signInWithPassword + updateUser({ password }) — client-side, sama pola auth existing). Avatar tetap localStorage cosmetic (tidak ada kontrak DB untuk avatar user). Layak build ✓ + npm test (severity) ✓; delete flow real Supabase belum diuji; mock flow belum diuji browser.


## 12. Goal: tulis README.md

**Tujuan**: `README.md` di root repo — deskripsi project + how to use.

**Isi minimal** (detil tapi singkat):
- Judul + tagline
- Stack & struktur folder
- Yang sudah jalan vs belum (honest status, jangan klaim lebih dari kode)
- Setup fresh DB: Supabase (project, keys, set app.allow_drop → schema.sql → seed.sql), `.env.local`, `npm install`, `npm run dev`. Setup DB lama (sudah ada): JANGAN schema.sql (drop cascade) — hanya `database/migrate-pairing-code.sql` + seed.sql bila perlu.
- Penggunaan: login, claim perangkat, 6 halaman dashboard
- Firmware: belum ada feeding cycle — hanya demo/net-test; tidak di-flash ke alat nyata tanpa implementasi
- API: 21 verb handler / 16 path, alat pakai X-Device-Key, dashboard pakai login
- Catatan jujur: threshold belum divalidasi dokter hewan, bukan alat diagnosis
- Flaws known (top-4): #1 claim flow → DONE; #2 foto upload → DONE; #3 severity dobel → test ada (npm test); #4 schema destruktif → guard + migrasi ada (belum dijalankan di DB)

**Batas**: tidak over-claim (jangan bilang "sudah jalan penuh" — feeding cycle belum ada); jangan klaim firmware ready; jangan klaim threshold valid.

## MAIN-ISSUES — Sisa masalah tersisa (semua konteks, terurutkan berdasarkan ancaman)

> Status: top-4 critical + 7 sedang app DONE 2026-11-28 (foto/severity/schema dengan caveat honest — lihat SKIPPED/BLOCKERS). Tidak ada sesuatu di bawah yang bisa diklaim fixed hanya dari inspeksi kode.

### [CRITICAL] — ctx firmware/device (terblokir; butuh desain ulang + alat fisik + toolchain)
1. **Feeding cycle tidak ada** — servo + 30-menit wait + leftover read + POST /api/device/feedings + PATCH sisa + schedule-id matching — `demo.cpp` hanya print distance+weight; `net_test.cpp` hanya heartbeat+schedules. **Terblokir.**
2. **Sensor tidak dikirim ke backend** — `net_test.cpp` kirim body kosong `{}`; bowl_weight_g/hopper_level_pct tidak pernah terkirim → dashboard tampil seed/lama. **Terblokir.**
3. **Offline queue tidak ada** — deck janji "simpan & kirim ulang saat offline"; firmware tidak ada storage queue; gagal → data hilang. **Terblokir.**
4. **Power budget mismatch** — deck: servo supply terpisah + common ground; diagram: servo+ESP32 dari satu rail 5V ≥2A. Mungkin brownout. Perlu pengukuran/schematic review.
   - **Actual board (2026-11-30)**: NodeMCU ESP32 Type C V1.1.0 (Starlectric/DOID). Spec card: 25 IO / 6 ADC / 4 MB flash / 520 KB SRAM / 240 MHz / VIN 7–9V. VIN 7–9V = klaim vendor — belum diverifikasi ke board asli (label VIN + regulator onboard); belum ditetapkan rail/supply. Jangan memanggil "aman 5V" atau memaksa 9V tanpa verifikasi.
5. **Calibration mismatch** — `demo.cpp` `REF_WEIGHT_G = 45.6` vs deck (slide 14) 25.1 g. Catatan di demo.cpp (nilai tidak diganti). Perlu pengukuran fisik.

### [MEDIUM] — ctx firmware/device (§6 sedang; mostly terblokir desain)
6. **Scheduler/Clock tidak ada** — RTC vs jadwal cache; buka servo tepat waktu. (terblokir)
7. **Dispenser tidak ada** — servo MG996R tidak diimplementasi sama sekali. (terblokir)
8. **Hopper Level tidak ada** — konversi jarak → persen isi tidak diimplementasi (catatan di hardware.cpp). (terblokir)
9. **Storage tidak ada** — hanya calibration prefs; tidak ada jadwal cache / pending storage. (terblokir)
10. **API Client tidak ada** — kirim JSON tapi tidak parse response, tidak retry saat offline, tidak simpan gagal. (terblokir)
11. **Main Loop tidak ada** — deck: timer menjalankan semua modul; tidak diimplementasi. (terblokir)
12. **Tidak ada JSON library** — firmware tidak bisa parse response schedules. (terblokir)
13. **Flash/SRAM/TLS asumsi belum diukur** — 4 MB flash onboard (WROOM) asumsi; firmware lengkap ~1–2 MB — belum diverifikasi.
14. **TLS tanpa verifikasi** — `net_test.cpp` `setInsecure()`. komentar DEMO ONLY; production harus setPeer/fingerprint.

### [MEDIUM] — ctx app (§2 sedang tersisa)
15. **Notifikasi read-state di localStorage** — `read-state.js`. Tidak sinkron lintas perangkat/tab; hilang saat clear storage. Diakui MVP design — bukan bug; tetap medium untuk akurasi.

### [MEDIUM-HONESTY] — verifikasi gap (claim & schema belum dijalankan di DB sungguhan)
16. **Claim claim e2e belum pernah dijalankan ke DB sungguhan** — "#1 DONE" belum terverifikasi end-to-end; hanya mock load + node parse.
17. **Severity JS vs SQL fungsi belum diverifikasi** — test JS-only (scripts/check-severity.mjs); `reclassify_feedings()` SQL belum di-compare live.
18. **Schema/seed/migrate belum dijalankan di DB sungguhan** — guard `app.allow_drop` + migrate-pairing-code.sql terverifikasi secara teks saja.

### [SKIPPED] — harmless (user skip, sesuai instruksi)
- Dead CSS `.auth-hero`, `.logo` di `globals.css` (tidak dipakai)
- `BarChart` `STATUS_VAR[r.status]` — status baru/pending → `var(--undefined)` (rentan saat status baru ditambah)
- `.env.example` merujuk `docs/SETUP.md` yang tidak ada
- Demo keys di repo (`pf_demo_*`) — OK untuk demo, BUKAN template produksi
- Tidak ada test otomatis/CI — sekarang ada 1 test JS-only severity (scripts/check-severity.mjs); skip
- UI template-ish; struktur 16 routing; REST per-resource — konsisten, bukan bug
- ECHO divider 1k+2k, servo 50Hz PWM, NTP sync saat lostPower, Preferences untuk calibration, Heartbeat 30 detik — semua terverifikasi sesuai deck; bukan flaw
- Agregated endpoint `/api/dashboard` (6 HTTP requests per render) — opsi optimasi, perlu ukur; bukan fix wajib

### [DEFERRED] — WiFi / koneksi / provisioning (dijadwalkan untuk reroute bareng di akhir)
- `secrets.h` hard-coded SSID/password — no captive portal / BLE / onboarding HP/browser
- Device didaftarkan via seed SQL manual — tidak ada flow provisioning nyata
- Notifikasi ke device (HP/PC) tidak ada
- Custom domain absent; DB provisioning absent — backend manual, tidak ada custom domain
- **API key reprovision flow** — dashboard generate key baru (`POST /api/device/api-key`) tapi device harus direprovision manual
- Provisioning documentation absent — tidak ada endpoint buat device baru / mekanisme tampil ID

### [BLOCKER] — global (terblokir untuk semua sisa reroute)
- Full build/dev: next 16.4.6 build ✓ (localhost:3000 dev server berjalan) — tapi backend Supabase + fixture DB belum teruji di deploy nyata
- Claim e2e: butuh Supabase project + device asli
- Schema/seed/migrate + severity-vs-SQL: butuh Postgres
- Firmware compile: arduino-cli + esp32:esp32@4.0.0 di tools/ ✓ (demo.cpp + provision.cpp ter-compile) — terblokir untuk flash/boot tanpa user konfirmasi
- Hardware verification (calibration mismatch, power budget servo): butuh alat fisik + pengukuran
- Slide 1–4 visual belum terverifikasi (teks PDF OK); slide 7/10 schematic & diagram — butuh hands-on view


- 2026-12-01: **Reverse-Claim pairing (6-digit short-lived token) diimplementasi** — (1) DB: kolom `devices.hardware_id` (MAC ESP32, unique) + tabel `pairing_tokens` (6 digit, 10 menit, sekali pakai, RLS aktif tanpa policy → hanya service_role). File: `database/migrate-reverse-pair.sql` (non-destruktif) + `database/schema.sql` diupdate. ⚠️ **Migrasi belum di-apply ke Supabase — user perlu run di SQL Editor** (bukan terverifikasi live). (2) Backend: `POST /api/device/pair-token` (browser, Bearer JWT → token 6 digit + expires_at + ttl 600s) + `POST /api/device/pair` (ESP32, token sekali pakai → create/update devices → emit api_key baru sekali). Validator di `backend/http.js`: `requirePairToken` (6 digit) + `requireHardwareId` (MAC format). App routes: `app/api/device/pair-token/route.js` + `app/api/device/pair/route.js`. Semua `node --check` lulus. **Belum pernah dijalankan HTTP** (tidak POST ke DB production). (3) Frontend: `ConnectDeviceView` + `ClaimModal` rewrite — token box `NNN NNN` + countdown + auto-detect (getSession tiap 3 detik) + 3 langkah panduan + tidak ada tampilan api_key (ESP32 nhậnnya otomatis). api-mock/api-supabase/api.js: `createPairToken`. CSS: `.pair-code-box` / `.pair-steps` / `.pair-wait`. PetView BE-02: GET `/api/pet` → return 200 null (bukan 404 fatal) — DashboardView sudah handle null (blank card). `next build` lolos (4.43s, 24 halaman, routes `/api/device/pair` + `/api/device/pair-token` terdaftar). Keputusan: multi-device claim manual (FEED-XXXX code) **ditinggal** untuk reverse-claim flow baru — claim lama biarkan jalan (compat). Tidak terverifikasi di browser. (4) Firmware unified `firmware/pawfeeder/pawfeeder.ino` — pinout (GPIO 0 BOOT button, GPIO 2 LED status, TRIG 5 / ECHO 18 / HX 25:26 / RTC SDA21 SCL22), NVS Preferences `pawfeeder` (ssid/pass/api_key/api_url/device_id) + `calib` (offset/scale),  captive portal (SSID PawFeeder-XXXX dari MAC, DNS wildcard, WebServer), reverse-claim POST `/api/device/pair` → simpan NVS → sukses page → exit → STA mode, BOOT hold 5s → factory reset + AP mode, heartbeat POST `/api/device/readings` 30 detik, 401 x3 → unpair recovery + AP mode. Boot langsung STA bila kredensial ada (bukan AP 5 menit). **Compile ✓ — 89% flash (1,179,489/1,310,720), 16% SRAM (53,648/327,680) — NOT flashed** (butuh konfirmasi). Servo/feeding cycle/hopper-%/offline queue — belum termasuk (defor).
