# Pervasive Rotating Plan

Audit read-only Pervasiv/PawFeeder (backend + frontend + database + firmware).
Setiap flaw: **lokasi** (`file:line`), **masalah** yang disebabkan kode itu, **status** (FIXED / OPEN / REFERENCE).
Boundary jujur: tidak ada SQL run, HTTP test, browser test, atau flash device yang dieksekusi. Ini analisis kode, bukan hasil runtime.

---

## CRITICAL

### C1. Konflik urutan migrasi (OPEN)
- Lokasi: `database/migrate-device-user-unique.sql:18` vs `database/migrate-multi-device.sql` (~baris drop index).
- Masalah: `device-user-unique` membuat `devices_user_id_key` (1 device/user); `multi-device` DROP index itu. Menjalankan yang pertama **setelah** yang kedua membuat ulang constraint 1-device/user → multi-device rusak diam-diam.
- Solusi: tandai `device-user-unique.sql` OBSOLETE/hapus; dokumentasikan urutan wajib.

### C2. `build/` + `.impeccable/` tidak di-gitignore (OPEN)
- Lokasi: `.gitignore` (tidak ada entri `build/`, `.impeccable/`); `build/` = snapshot repo 21k+ baris; `.impeccable/live/_tmp_livejs.js` 14,689 baris.
- Masalah: saat push, artefak build + file tmp raksasa ikut ter-commit (bloat + potensi bocor file design internal).
- Solusi: tambah `build/` dan `.impeccable/` ke `.gitignore`.

### C3. Seluruh pekerjaan uncommitted (OPEN)
- Lokasi: `git status` (banyak `M`/`D`).
- Masalah: tidak ada commit → perubahan rapuh/hilang.
- Solusi: commit sebelum lanjut.

---

## MEDIUM

### M1. Rate limit in-memory per-instance (OPEN)
- Lokasi: `backend/routes/device-pair.js:8-30` (`buckets = new Map()`).
- Masalah: state per proses; serverless multi-instance tidak berbagi → brute-force 6-digit token bisa lolos antar instance; limit bukan global.
- Solusi: backing Supabase/Redis, atau terima untuk demo single-instance.

### M2. Open AP tanpa passphrase (OPEN)
- Lokasi: `firmware/pawfeeder/pawfeeder.ino` `enterProvisioningMode()` → `WiFi.softAP(apSsid)` tanpa sandi.
- Masalah: siapa pun di 2.4GHz bisa masuk portal.
- Solusi: setup secret per-device sebelum rilis.

### M3. Firmware flash headroom tipis (OPEN)
- Lokasi: compile output 95% (1,248,345/1,310,720) — sisa 62,375 byte.
- Masalah: `useBuiltinCACertBundle()` ~70KB; fitur tertunda (servo/feeding/offline queue) belum diukur muat.
- Solusi: produksi pakai `setCACert(rootCA)` (~1.3KB) atau `PartitionScheme=huge_app`; jangan simpulkan tanpa ukur.

### M4. HistoryView N+1 fetch pet (OPEN)
- Lokasi: `frontend/components/views/HistoryView.js:22-24` (`devices.map(async d => getPet(d.id))`).
- Masalah: N HTTP call per load.
- Solusi: batch endpoint atau sertakan pet di device view.

### M5. Write amplification `last_seen_at` (OPEN, acceptable)
- Lokasi: `backend/device-auth.js:15-16` (update tiap request alat).
- Masalah: satu write per heartbeat (30s).
- Solusi: terima, atau throttle.

---

## LOW / HYGIENE

### L1. `setInsecure()` di sketch referensi (REFERENCE)
- Lokasi: `firmware/net-test/net_test.cpp:33`.
- Masalah: skip cert check (demo). Sketch superseded, bukan produksi.
- Status: REFERENCE — pawfeeder produksi sudah pakai `useBuiltinCACertBundle()`.

### L2. REF_WEIGHT 45.6 vs deck 25.1 belum diverifikasi (OPEN)
- Lokasi: `firmware/demo/demo.cpp` (komentar).
- Masalah: angka kalibrasi belum dikonfirmasi ke alat.
- Status: sudah dikomentari; belum diukur.

### L3. Plaintext demo API keys di seed (OPEN, demo-only)
- Lokasi: `database/seed.sql` (`pf_demo_…`).
- Masalah: demo keys plaintext di repo; hash yang disimpan.
- Status: demo-only; catatan saja.

### L4. `pet-photos` bucket publik (OPEN)
- Lokasi: `database/schema.sql` (storage bucket public).
- Masalah: URL foto publik, privacy rendah.
- Status: by design; catatan.

### L5. Mock mode in-memory (OPEN, honest flag)
- Lokasi: `frontend/data/api-mock.js`.
- Masalah: full reload reset state.
- Status: honest flag di code.

---

## FIXED (sudah diverifikasi saat ini)

| Flaw | Lokasi | Status |
|------|--------|--------|
| Pairing non-atomic | `backend/routes/device-pair.js` → RPC `pair_device_with_token` | FIXED |
| `/api/device/claim` stale | route dihapus; frontend `claimDevice` dihapus | FIXED |
| Portal HTML unescaped | `firmware/pawfeeder/pawfeeder.ino` `htmlEscape` | FIXED |
| TLS `setInsecure` di firmware | `httpRequest` → `useBuiltinCACertBundle()` | FIXED |
| Duplicate PairingFlow UI | `ConnectDeviceView` export `PairingFlow`; `DeviceView` import | FIXED |
| pet-photo DELETE tanpa warnings | `backend/routes/pet-photo.js` return warnings | FIXED |
| api_url hilang di form portal | `portalHtml()` input `api_url` | FIXED |
| BOOT hold latch | `bootResetTriggered` | FIXED |
| Serial case bug | `tolower(Serial.read())` | FIXED |
| Token spasi/tanda hubung | `cleanToken.replace(...)` | FIXED |
| `getApSsid` potong MAC | `mac.length() - 5` + strip colon | FIXED |
| `syncFromNtp` tidak set RTC | `rtc.adjust(...)` | FIXED |
| `getCurrentPet` 404 fatal | GET return 200 null | FIXED |

---

## Rate & leak (dengan alasan)

- **Listener/interval leak: TIDAK ada.** Semua `setInterval`/`addEventListener` punya cleanup (`AppShell:286-288`, `Modal:12-15`, `ConnectDeviceView:40-56`, `api-mock:219`, `api-supabase:84`).
- **RAM leak: tidak terdeteksi.** Firmware SRAM 16%; frontend tanpa accumulation.
- **Info leak:** anon key browser (normal), demo keys di seed, foto publik. Tidak ada service-role key di client.
- **Rate:** hanya `device-pair` (in-memory). Endpoint alat lain pakai X-Device-Key (acceptable).

---

## TIDAK dieksekusi / unverified

- Tidak ada run SQL, HTTP test, browser test, flash device.
- `build/` & `.impeccable/` bukan kode produksi.
- Migration-order hazard (C1) adalah analisis kode, bukan hasil run.

---

## Update 2026-12-10 (fix level-by-level)

**FIXED baru:**
- Fix A: halaman sukses portal — hapus meta-refresh, tambah "boleh tutup halaman ini" (`pawfeeder.ino` successHtml). Compile ✓ 95%.
- Fix B: poll pairing tambah `visibilitychange` (cek ulang saat tab visible) (`ConnectDeviceView.js`). Build ✓.
- C1: `migrate-device-user-unique.sql` diberi header OBSOLETE.
- C2: `.gitignore` tambah `build/` + `.impeccable/` (git check-ignore ✓).

**C3 (uncommitted):** aksi commit = user, tidak dilakukan otonom.

**MEDIUM (M1-M5):** production-gate / design decision — rate-limit external store, AP secret, CA/partition, N+1, last_seen throttle. Tidak ada fix kode yang murah+aman tanpa bloat; didokumentasikan sebagai risiko, bukan bug runtime.

**LOW (L1-L5):** reference/demo/honest-flag — tidak diubah.
