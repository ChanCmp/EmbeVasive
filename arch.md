# arch.md — Instruksi perbaikan Critical Issues

> Dokumen ini adalah **arahan eksekusi**, bukan kode terverifikasi. Tak satu pun item di bawah sudah dibuktikan jalan — firmware tidak dicompiler, tidak di-flash, tidak ada device asli di jaringan. Saat device datang, satu-satu eksekusi dan tunggu hasil, baru pindah item.

## Status saat ini (2026-11-30)

- Backend/app verifikasi sebagian runtime (parse + test severity JS). **Tidak** ada e2e di Supabase.
- Firmware: `demo.cpp` (ultrasonik + HX711 only), `hardware.cpp` (ultrasonik only), `net_test.cpp` (WiFi + heartbeat). **Tidak ada** feeding cycle, servo, scheduler, offline queue, atau hopper level.
- Board: NodeMCU ESP32 Type C, V1.1.0 (Starlectric/DOID, Shopee). Spec card: 4 MB flash, 520 KB SRAM, 240 MHz, 25 digital IO. **Spec card = klaim vendor, bukan datasheet resmi.** VIN 7–9V vs rail 5V deck = belum ditetapkan.
- Backend contract sudah terverifikasi dari kode (lihat `backend/routes/device-feedings.js`, `backend/routes/device-feeding-by-id.js`, `backend/routes/device-readings.js`).

## Urutan eksekusi saat device datang

1. Phase 0 — verifikasi board + rail/power (sebelum servo wiring)
2. Phase 1 — calibration (tare + REF_WEIGHT_G) — sebelum dispense
3. Phase 2 — feeding cycle
4. Phase 3 — sensor telemetry (bowl + hopper level)
5. Phase 4 — offline queue
6. Phase 5 — provisioning flow (app-side, paralel)
7. Phase 6 — power budget verification (pasca-build)

> Jangan mulai Phase 2 sebelum Phase 0 selesai dan rail dipastikan — jangan wiring servo sebelum rail/power diputuskan.

---

## Phase 0 — Verifikasi board & rail/power

**Tujuan:** tidak mendesain dari klaim Shopee; putusan rail diambil sebelum wiring.

1. Cek label board asli:
   - Vin/VIN tertulis berapa? (per spec card VIN 7–9V — cek label, jangan percaya spec card sembarangan)
   - 3V3 output tersedia?
   - Regulator onboard (VIN→3.3V LDO) ada?
2. Cek pin map asli vs deck:
   - G5 = TRIG? G13 = Servo? G18 = ECHO? G21/G22 = SDA/SCL? G25/G26 = HX_DT/HX_SCK?
   - G13 SERVO — verifikasi placement, jangan berasumsi.
3. Cek wiring:
   - ECHO 3.3V via divider 1k+2k → 3.33V (sesuai schematic deck).
   - HX711 DT/SCK + 3.3V supply — ground di common.
   - Servo: 5V rail terpisah + common ground.
   - I2C G21/G22 (SDA/SCL).
4. **Putusan rail/supply** — ditetapkan di sini, bukan nanti:
   - Servo supply: 5V rail terpisah (bukan dari ESP32 3.3V).
   - ESP32 rail: sesuai label board (VIN 7–9V spec card vs 5V deck = belum ditetapkan; bila conflict, desain ulang sebelum servo wiring).
   - Common ground untuk semua.
5. Catat keputusan di plan.md §6 #5.

---

## Phase 1 — Calibration

**Tujuan:** `REF_WEIGHT_G` dan konversi sensor ditetapkan pada fisik sebelum dispense.

1. Cek nilai deck: slide 14 klaim "kalibrasi 25.1 g" (`REF_WEIGHT_G = 25.1`).
2. Cek nilai kode: `demo.cpp` `REF_WEIGHT_G = 45.6`. Dua angka berbeda — **jangan** ubah salah satunya tanpa pengukuran fisik.
3. Setelah board dispose tray (empty):
   - Ukur zero-offset ke load cell (tray kosong).
   - Tarik 25.1g (atau nilai deck) → `scale.calibrate_scale(REF_WEIGHT_G, 15)`.
   - Verifikasi pembacaan dengan 2–3 item berat yang diketahui (mis. 10g, 50g, 100g).
4. Catat nilai konversi hopper level di workspace: jarak empty vs full — definisi belum ada; **jangan** asumsi.
5. Update kode bila nilai deck benar (bukti), atau update plan.md bila board membutuhkan nilai baru — hanya setelah Phase 0+1 lulus.

---

## Phase 2 — Feeding cycle

**Tujuan:** firmware menjalankan siklus makan yang menentukan inti aplikasi.

### Kontrak API (dari kode terverifikasi)

- `GET /api/device/schedules` → body `[{ id, feed_time: "HH:MM" }]` (jadwal aktif, urut jam).
- `POST /api/device/feedings` body: `{ schedule_id?, scheduled_at: "ISO 8601", dispensed_g: number }` → **201** `{ id, status }`.
- `PATCH /api/device/feedings/[id]` body: `{ leftover_g: number }` → `{ id, leftover_g, status }`. `leftover_g <= dispensed_g` (else 400).
- `scheduled_at` tidak boleh > now (+5 menit).

### Urutan flow yang benar (counter-contract di verify code)

```
1. Saat jam jadwal cocok (NTP/RTC):
   - pilih schedule_id
   - set servo pose "buka" → tunggu makanan turun
   - hitung dispensed_g (scale tray)
   - POST /api/device/feedings { schedule_id, scheduled_at: now, dispensed_g }
   - simpan id + scheduled_at + dispensed_g ke flash (Preferences)
2. Tunggu 30 menit (delay loop, bukan delay() blocking)
3. Baca bowl_weight/leftover (scale di tray setelah pet selesai makan)
4. PATCH /api/device/feedings/[id] { leftover_g }
   - id dari flash (saved di step 1)
   - jika power loss sebelum PATCH: id tetap ada di flash, bisa retry PATCH saat reboot
```

**Jangan** postponing POST sampai setelah 30-menit wait: `scheduled_at` dan `dispensed_g` datang tepat setelah dropper menjatuhkan makanan (per `device-feedings.js` header comment: "Dipanggil tepat setelah dropper menjatuhkan makanan. leftover_g menyusul lewat PATCH"). Postponing membuat session salah timestamp dan hilang jika power loss.

### Struktur file baru

- `feed.h` / `feed.cpp`: fungsi `runFeedCycle()` — file baru, tidak modifikasi demo.cpp.
- `schedule.cpp`: simpan/load jadwal ke flash (pattern Preferences yang sama dengan calibration).
- `servo.cpp`: G13, ESP32Servo (`Servo.h`), 50Hz PWM. pose tertutup vs terbuka.
- `clock.cpp`: NTP sync saat lostPower + DS3231 RTC untuk kalibrasi waktu — konfirmasi mana dipakai.
- `ArduinoJson` untuk parse `/api/device/schedules` — net_test.cpp saat ini tidak parse body.

### Verifikasi

- Jangan percaya status HTTP 201 sendiri — cek Supabase table `feedings` untuk melihat record benar
- (catatan: testing e2e butuh device + backend live, bukan hanya desain)

---

## Phase 3 — Sensor telemetry (bowl + hopper)

**Tujuan:** `bowl_weight_g` dan `hopper_level_pct` masuk ke dashboard real-time.

### Kontrak

- `POST /api/device/readings` body: `{ bowl_weight_g?, hopper_level_pct? }` — keduanya optional; body `{}` tetap sah sebagai heartbeat (hanya update last_seen_at).
- `bowl_weight_g`: dari HX711 scale di tray hasil dispense terakhir (mekanisme tray non-load-bearing — belum ditentukan).
- `hopper_level_pct`: konversi jarak ultrasonik ke persen isi hopper (empty vs full jarak, di-record saat Phase 1). Formula deck belum terdokumentasi — hardcode di kode Phase 3, bukan asumsi.
- `hopper_level_pct` ke backend = 0–100 (requireNumber).

### Kontrak/verifikasi

- Dashboard `/angkat` (DeviceView) sudah menampilkan bowl/hopper dari `devices` table — tidak perlu perubahan UI.
- Heartbeat `{}` setiap 30 detik (sama dengan OFFLINE_AFTER_MS = 3 menit di derive.js).
- **Jangan** kirim bowl/hopper sebelum Phase 0 konversi sensor diverifikasi di fisik.

---

## Phase 4 — Offline queue

**Tujuan:** simpan pending posting di flash saat koneksi gagal; kirim ulang saat WiFi up.

> Catatan: ini **firmware-side**, tidak butuh DB/backend sebagai prasyarat. Database hanyalah penerima. Yang terblokir adalah compile/flash.

### Desain

- Saat request gagal (WiFi down / error): simpan pending entry ke flash (Preferences): `{ endpoint, body, retry_count, last_attempt }`.
- Pattern:
  ```
  POST readings OK  → simpan bowl/hopper ke flash
  POST feedings OK  → simpan feedings id ke flash
  PATCH feedings OK → simpan leftover_g ke flash
  jika any request gagal → tambah entry ke flash
  saat WiFi up → retry semua entry, hapus sukses
  ```
- Limit queue: 10 entries (belum ditentukan di deck — tetapkan sendiri, atau komended).
- Back-off: retry setiap 30 detik, bukan tiap loop.

### Kontrak

- Request body + endpoint = sama dengan request normal.
- Queue entry = satu JSON string (endpoint + body + retry_count).

---

## Phase 5 — Provisioning flow (app-side, paralel)

**Tujuan:** device yang datang di dashboard harus dikenali dengan jelas, dapat di-unpair, dan dapat di-claim ulang oleh akun lain.

### Yang SUDAH ada (verifiable di kode)

- `POST /api/device/claim` — `frontend/components/views/ConnectDeviceView.js` — claim dengan `pairing_code` (form submit).
- Schema `devices.pairing_code` (default PG random, unik).
- `POST /api/device/unpair` **BARU** (2026-11-30) — user-side (auth user), **atomik** via RPC `public.unpair_device(p_user_id, p_device_id)` (satu transaction Postgres: ownership-check + `FOR UPDATE` lock → snapshot arsip → hapus pets+feeding_schedule (feedings cascade) → reset device + rotate api_key + pairing_code regenerate → return `{ ok, pairing_code, api_key }` **hanya setelah commit**; error di tengah = rollback total, no partial state). Tabel `device_archive` durable: `device_id ... on delete set null` (device dihapus nanti → arsip tetap utuh). Migration `migrate-device-archive.sql` = tabel + function + revoke.
- UI: `DeviceView.js` — tombol "Lepaskan pairing" → modal konfirmasi (peringatan destructive) → modal hasil dengan kode pairing baru + API key baru + salin. Mock + supabase wiring jalan.
- DB: partial unique index `devices_user_id_key` di schema.sql + `migrate-device-user-unique.sql` + tabel `device_archive` di schema.sql + `migrate-device-archive.sql` — **belum dijalankan** — butuh Supabase.

### Yang MEMBAGI user-side vs device-side

- User-side flow: login → Add device → ConnectDeviceView (klaim code) → claim → dashboard. Ini **sudah ada** sekarang.
- **Multi-device (1 user → banyak devices)** — diaktifkan 2026-12-01: `feeding_schedule` jadi per-user + join `schedule_device`; `devices_user_id_key` DIHAPUS di schema + migrasi; claim TIDAK lagi 409 bila ada device lain (device milik orang lain → 404). DB constraint `(user_id, feed_time)` + `(schedule_id, device_id)` di schedule_device.

### 2026-12-01 — Reverse-Claim (server-side + firmware unified)

**Selesai diimplementasi — kode OK, belum ter-verify end-to-end (butuh Supabase + perangkat).**

- DB: kolom `devices.hardware_id` (MAC ESP32, unique) + tabel `pairing_tokens` (6 digit, 10 menit, sekali pakai, RLS tanpa policy → hanya service_role). File: `database/migrate-reverse-pair.sql` + diupdate `database/schema.sql`. **Belum di-apply** — user harus run di SQL Editor.
- Backend: `POST /api/device/pair-token` (browser, Bearer JWT → token 6 digit + expires_at + ttl 600s) + `POST /api/device/pair` (ESP32, token sekali pakai → emit api_key → simpan hash → balas `{ device_id, device_name, api_key }`). Validator `backend/http.js`: `requirePairToken` + `requireHardwareId`. App routes di `app/api/device/pair*/route.js`. Tidak teruji HTTP.
- Frontend: `ConnectDeviceView` + `ClaimModal` rewrite — token box `NNN NNN` + countdown 10 menit + auto-detect (getSession 3 s) + 3 langkah panduan + tidak tampilkan api_key. Mock + supabase wiring jalan. `next build` lulus.
- Firmware unified `firmware/pawfeeder/pawfeeder.ino` — pinout documented (GPIO 0 BOOT button 5 s factory reset, GPIO 2 LED status, TRIG 5/ECHO 18/HX 25:26/RTC SDA 21 SCL 22), NVS Preferences `pawfeeder` + `calib`, captive portal + reverse-claim POST `/api/device/pair` → simpan NVS → success page → exit → STA mode, heartbeat 30 s, 401 ×3 → unpair recovery + AP mode. Boot langsung STA bila kredensial ada. **Compile ✓ 89% flash / 16% SRAM — belum di-flash.**
- Keputusan: alur reverse-claim menggantikan claim manual FEED-XXXX (claim lama tetap jalan untuk compat). Simpan pending: servo/feeding cycle/hopper-%/offline queue (terdefer sebagai sama-sama perlu perangkat).

### Yang belum ada (keputusan user)

- **Firmware pairing mode**: device menampilkan kode pairing fisik (LCD/serial/OLED). **Belum ada di firmware.** Opsional — saat ini device belum menampilkan kode; user mengetik kode di ConnectDeviceView setelah seed SQL.
- **Endpoint register device baru**: tidak ada. User konfirmasi dulu sebelum menambahnya; seed SQL manual masih diterima fase awal.
- **API device-side token**: device authenticates via `X-Device-Key` → server-side (`device-auth.js`) — bukan user login. Perangkat tidak perlu login ke dashboard; pairing adalah user-side claim + device tetap pakai X-Device-Key.
- **Captive-portal/AP-mode**: dijelaskan oleh user sebagai pola visual (seperti router web UI login). **Bukan sudah dikonfirmasi** — kalau dikerjakan, itu paket terpisah (AP + web server + captive portal + poll status). Hambatan realitas: firmware saat ini hanya STA + heartbeat. Lihat Phase 1. JANGAN klaim tersampaikan sebelum device bisa dikompiler dan di-flash; butuh perangkat + toolchain (sudah terinstal di tools/).

### Catat

- Provisioning app-side **tidak butuh device fisik** — tapi butuh backend/web app berjalan.
- Unpair harus berbarengan dengan re-pairing flow (unpair lalu claim ulang oleh user lain dengan kode baru).

---

## Phase 6 — Power budget verification (pasca-build)

**Tujuan:** memastikan hardware menjalankan semua komponen tanpa brownout.

1. Servo supply terpisah: MG996R butuh 5V — charger 5V ≥ 2A + wire terpisah (per deck).
2. ESP32 rail — sesuai label board (Phase 0).
3. Kapasitor 1000µF 16V — placement di rail (per deck).
4. Common ground untuk semua.
5. Catat arus puncak servo saat spike (terutama saat membuka servo berat terakhir kali).
6. Catat keputusan di plan.md §6 #5.

---

## Yang TIDAK diklaim selesai

| Item | Status |
|------|--------|
| Feeding cycle | Desain hanya; tidak ada compile/flash |
| Hopper level | Konversi belum dikodekan |
| Offline queue | Desain; tidak ada compile/flash |
| Calibration | Dua nilai tapi belum diverifikasi fisik |
| Power budget | Phase 0-6 membutuhkan fisik |
| Provisioning flow | Desain; backend masuk kategori "app verifikasi sebagian" |
| TLS production | `setInsecure()` masih demo-only, **belum diverifikasi** |

Jangan lihat ini sebagai "fix critical" sampai device diuji dan dashboard menunjukkan telemetri/feeding masuk.

---

## Catatan saat eksekusi

1. Jangan rename file yang sudah terpakai (demo.cpp, hardware.cpp, net_test.cpp) — tambahkan file baru.
2. Jangan ubah skema deck tanpa user konfirmasi.
3. Jangan kirim payload ke dashboard sebelum Phase 2-3 diverifikasi di fisik.
4. Setelah tiap fase: update plan.md dengan jujur (fase selesai / belum).
