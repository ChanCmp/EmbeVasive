# PawFeeder — Panduan Demo Test (`beta build`)

Folder `beta build` ini berisi paket file lengkap dan bersih (tanpa `node_modules` dan `.next`) yang siap dibawa/disalin ke perangkat lain untuk menjalankan demo test **PawFeeder** (Web Dashboard Next.js + Supabase + ESP32 Captive Portal Reverse-Claim).

---

## 1. Isi Paket Folder

| Path | Fungsi |
| :--- | :--- |
| `app/` | Routing Next.js App Router (halaman dashboard, login, dan seluruh API Route Handlers `/api/*`). |
| `backend/` | Logika backend, helper autentikasi, Supabase client, dan handler endpoint. |
| `frontend/` | Komponen UI, state management, API client (`api.js`), dan data simulasi (`mock.js`). |
| `shared/` | Domain logic bersama (`shared/domain`) untuk klasifikasi nafsu makan & severity. |
| `database/` | `schema.sql` (skema penuh Supabase), `seed.sql` (opsional data contoh), dan file migrasi. |
| `firmware/pawfeeder/pawfeeder.ino` | Firmware produksi terbaru ESP32 (Captive Portal + Reverse-Claim + field `URL Server Dashboard` + Heartbeat). |
| `scripts/check-severity.mjs` | Unit test domain severity (`npm test`). |
| `package.json`, `package-lock.json`, `next.config.mjs`, `jsconfig.json` | Konfigurasi & dependency Next.js 16 (React 19 + Supabase JS). |
| `.env.example`, `.env.local` | Template & file environment variable. |
| `pinout.jpg` | Referensi wiring pin ESP32 ke sensor. |
| `requests.http` | Contoh request HTTP untuk pengujian API manual. |

---

## 2. Apa Saja yang Dibutuhkan

### A. Software (di Laptop/PC Server Demo)
1. **Node.js v18+ atau v20 LTS** (sudah termasuk `npm`) — cek dengan `node -v` dan `npm -v`.
2. **Browser modern** (Chrome / Edge / Firefox / Safari).
3. **Koneksi internet** — dibutuhkan saat `npm install` pertama kali, font Google (`Montserrat`), dan akses ke **Supabase** (untuk mode demo real).
4. **Project Supabase aktif** (khusus mode demo real dengan ESP32 & database asli).
5. *(Opsional)* **Arduino IDE / Arduino CLI + ESP32 Board Core** — hanya perlu jika ingin flash ulang ESP32 (ESP32 yang sudah di-flash sebelumnya **tidak perlu di-flash ulang** untuk demo di lokasi baru).

### B. Hardware (untuk Demo dengan ESP32)
1. **ESP32 DevKit** yang sudah ter-flash `firmware/pawfeeder/pawfeeder.ino`.
2. **Kabel USB data / power bank 5V** untuk daya ESP32 (kabel data diperlukan hanya bila ingin melihat Serial Monitor `115200 baud`).
3. **Jaringan WiFi 2.4 GHz** (hotspot HP atau router WiFi) — **wajib 2.4 GHz**, karena ESP32 tidak mendukung WiFi 5 GHz.
   - *Tips:* Gunakan **Hotspot HP (2.4 GHz)** sebagai jaringan bersama antara laptop server dan ESP32 agar terhindar dari firewall/AP Isolation WiFi kampus atau kafe.
4. **HP atau laptop kedua** untuk membuka Captive Portal `PawFeeder-XXXX` saat pairing.
5. *(Opsional — jika demo bersama sensor fisik)* Lihat `pinout.jpg` dan tabel wiring berikut:

| Komponen | Pin ESP32 | Catatan |
| :--- | :--- | :--- |
| Tombol `BOOT` (Factory Reset) | `GPIO 0` | Bawaan board — tahan **≥ 5 detik** untuk reset pairing |
| LED Status | `GPIO 2` | LED onboard biru |
| HC-SR04 (`TRIG` / `ECHO`) | `GPIO 5` / `GPIO 18` | `ECHO` wajib lewat pembagi tegangan 1kΩ/2kΩ (3.3V) |
| HX711 (`DT` / `SCK`) | `GPIO 25` / `GPIO 26` | Load cell mangkuk |
| RTC DS3231 (`SDA` / `SCL`) | `GPIO 21` / `GPIO 22` | I2C |

---

## 3. Persiapan Awal (Sekali Saja di Laptop Baru)

### Langkah 1: Install Dependency
Buka terminal (PowerShell / Command Prompt / Bash) di dalam folder `beta build`, lalu jalankan:

```bash
npm install
```

Verifikasi bahwa instalasi dan test berjalan normal:

```bash
npm test
```

### Langkah 2: Pilih Mode Demo & Konfigurasi `.env.local`

Buka file `.env.local` di root folder `beta build` (atau salin dari `.env.example`). Ada **2 mode** yang bisa dipilih:

#### Opsi A — Mode Demo Real (Supabase + Pairing ESP32 Asli) *(Direkomendasikan untuk demo perangkat)*
1. Di dashboard **Supabase** → buka **SQL Editor**, jalankan isi file `database/schema.sql` (cukup sekali saat membuat database baru).
   - *(Opsional)* Jalankan `database/seed.sql` jika ingin mengisi contoh data awal; untuk demo pairing bersih dari nol, cukup `schema.sql` saja.
2. Di Supabase → **Authentication → Providers**, pastikan **Email** aktif (dan untuk demo cepat, matikan *Confirm email* agar akun baru bisa langsung login).
3. Di Supabase → **Project Settings → API**, salin URL & key ke `.env.local`:

```env
SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...

NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...

NEXT_PUBLIC_USE_MOCK=false
```

> **Penting:** Jangan bagikan `SUPABASE_SERVICE_ROLE_KEY` ke publik dan jangan beri prefix `NEXT_PUBLIC_`.

#### Opsi B — Mode Demo UI / Offline Mock (Tanpa Database & Tanpa ESP32)
Jika hanya ingin mempresentasikan tampilan dashboard tanpa koneksi Supabase/hardware, cukup isi `.env.local` dengan:

```env
NEXT_PUBLIC_USE_MOCK=true
```

---

## 4. Menjalankan Server Demo

### Untuk Demo Lokal Saja (di laptop yang sama)
```bash
npm run dev
```
Buka browser ke: `http://localhost:3000`

### Untuk Demo Real bersama ESP32 (Wajib bisa diakses dari LAN/Hotspot!)
ESP32 perlu menghubungi server Next.js melalui IP LAN laptop, sehingga server harus listen di semua interface (`0.0.0.0`):

**Mode Development (cepat):**
```bash
npx next dev -H 0.0.0.0 -p 3000
```

**Mode Production (lebih stabil & responsif saat presentasi):**
```bash
npm run build
npx next start -H 0.0.0.0 -p 3000
```

### Cek IP Address Laptop di Jaringan Demo
- **Windows (PowerShell / CMD):**
  ```powershell
  ipconfig
  ```
  Cari bagian **Wireless LAN adapter Wi-Fi** → catat nilai **IPv4 Address**, misalnya `192.168.43.120`.
- **macOS / Linux:**
  ```bash
  ifconfig | grep "inet "
  ```

URL Server Dashboard yang nanti dimasukkan di portal ESP32 adalah:
```text
http://<IP_LAPTOP>:3000
```
Contoh: `http://192.168.43.120:3000`

### Pastikan Windows Firewall Mengizinkan Port 3000
Jika ESP32 gagal menghubungi server saat pairing, izinkan port `3000` di Windows Firewall (jalankan PowerShell sebagai **Administrator**):

```powershell
New-NetFirewallRule -DisplayName "PawFeeder Demo Port 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

---

## 5. Alur Demo Pairing ESP32 (Captive Portal Reverse-Claim)

Pastikan `.env.local` sudah memakai **`NEXT_PUBLIC_USE_MOCK=false`** dan server berjalan di `0.0.0.0:3000`.

1. **Login ke Dashboard**
   - Buka `http://localhost:3000/login` di laptop, masuk atau daftar akun demo.
2. **Buat Kode Pairing 6 Digit**
   - Masuk ke menu **Perangkat** (`/perangkat`).
   - Klik **Hubungkan perangkat** / **Tambah perangkat**.
   - Catat **kode pairing 6 digit** yang muncul (berlaku beberapa menit).
3. **Pastikan ESP32 dalam Mode Pairing (AP Mode)**
   - Nyalakan ESP32. Jika baru pertama kali atau sudah di-reset, LED onboard biru akan **berkedip cepat (setiap 150 ms)** dan memancarkan WiFi bernama **`PawFeeder-XXXX`** (4 digit terakhir MAC pabrik, mis. `PawFeeder-CCF8`).
   - Jika ESP32 masih menyimpan WiFi lama, **tahan tombol `BOOT` (GPIO 0) selama ≥ 5 detik** sampai LED mulai berkedip cepat.
4. **Hubungkan HP ke Hotspot ESP32**
   - Dari HP, sambungkan WiFi ke **`PawFeeder-XXXX`** (tanpa password).
   - Halaman setup akan terbuka otomatis (Captive Portal). Jika tidak otomatis muncul, buka browser HP dan ketik:
     ```text
     http://192.168.4.1/
     ```
5. **Isi Form Setup di Portal**
   - **WiFi (2.4 GHz):** Pilih SSID WiFi/Hotspot 2.4 GHz yang sama dengan laptop (atau pilih opsi ketik manual jika SSID tidak muncul).
   - **Password WiFi:** Masukkan password WiFi tersebut.
   - **Kode pairing (6 digit):** Masukkan 6 digit kode dari dashboard.
   - **URL Server Dashboard:** Isi dengan `http://<IP_LAPTOP>:3000` (mis. `http://192.168.43.120:3000`).
   - Klik **Hubungkan**.
6. **Pairing Selesai & Verifikasi**
   - ESP32 akan tersambung ke WiFi, mengklaim device ke backend (`/api/pair/claim`), menyimpan konfigurasi ke NVS, dan langsung mengirim heartbeat pertama.
   - LED biru ESP32 berubah menjadi **menyala solid (diam)** menandakan online.
   - Dashboard di menu **Perangkat** otomatis menampilkan perangkat baru berstatus online.
7. **Buat Profil Hewan Peliharaan**
   - Masuk ke menu **Profil** (`/pet`) atau klik tambah profil untuk mendaftarkan profil hewan ke perangkat yang baru terhubung.

---

## 6. Referensi Cepat ESP32

### Arti Kedip LED Onboard (`GPIO 2`)
| Pola LED | Status |
| :--- | :--- |
| **Kedip cepat** (150 ms) | Mode AP Captive Portal (`PawFeeder-XXXX`) — menunggu pairing |
| **Kedip sedang** (400 ms) | Terhubung ke WiFi, sedang autentikasi / claim |
| **Menyala solid (diam)** | Online — terhubung ke WiFi dan sudah ter-pair dengan server |
| **Kedip lambat** (1500 ms) | Offline — mencoba menyambung ulang ke WiFi |

### Perintah Serial Monitor (`115200 baud`, jika terhubung via USB)
| Tombol | Fungsi |
| :--- | :--- |
| `p` | Hapus konfigurasi WiFi/API key di NVS & masuk ulang ke AP provisioning mode |
| `t` | Tare (nol-kan) timbangan HX711 & simpan offset ke NVS |
| `c` | Kalibrasi HX711 dengan berat referensi (`45.6 g`) & simpan ke NVS |
| `n` | Baca nilai sensor (berat HX711, jarak HC-SR04, waktu RTC) sekali |

### Jika Perlu Flash Ulang Firmware
Buka `firmware/pawfeeder/pawfeeder.ino` di Arduino IDE (Board: **ESP32 Dev Module**) dengan library terpasang:
- `RTClib` (Adafruit)
- `HX711` (Rob Tillaart)
- `ArduinoJson` (v7)

---

## 7. Troubleshooting Cepat Saat Demo

| Masalah | Penyebab Umum & Solusi |
| :--- | :--- |
| Portal `192.168.4.1` tidak terbuka di HP | Matikan **Data Seluler** sementara di HP agar request diarahkan ke WiFi `PawFeeder-XXXX`, lalu akses `http://192.168.4.1/` langsung. |
| WiFi demo tidak muncul di dropdown ESP32 | Pastikan WiFi menggunakan pita **2.4 GHz** (bukan 5 GHz), atau pilih opsi input SSID manual di dropdown. |
| Pairing gagal / timeout menghubungi server | 1) Pastikan server dijalankan dengan `-H 0.0.0.0`, 2) cek IP laptop (`ipconfig`), 3) pastikan **Windows Firewall** mengizinkan port `3000`, 4) gunakan **Hotspot HP** jika WiFi publik memblokir komunikasi antar-perangkat (*AP Isolation*). |
| Dashboard hanya menampilkan data dummy / tidak mau pair | Cek `.env.local` — pastikan `NEXT_PUBLIC_USE_MOCK=false`, lalu **restart** server Next.js. |
| Ingin memindahkan ESP32 ke WiFi atau akun lain | Tahan tombol **`BOOT` (GPIO 0)** pada ESP32 selama **≥ 5 detik** hingga LED berkedip cepat, lalu ulangi Langkah 5. |
