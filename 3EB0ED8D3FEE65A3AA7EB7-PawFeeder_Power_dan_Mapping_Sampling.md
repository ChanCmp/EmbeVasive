# PawFeeder — Dokumentasi Power & Mapping Sampling

---

## Bagian 1: Power Input, Servo & Ultrasonic (Sisi Embedded)

### 1. Arsitektur Power Input (Satu Sumber Daya)

Seluruh sistem PawFeeder dicatu dari **satu kabel USB-C tunggal** (charger HP standar `5 V >= 2 A` dengan kabel USB-A ke USB-C) yang **langsung dicolok ke port USB-C onboard ESP32 DevKit** — breakout USB-C sudah diganti (revisi 2026-12-21). Rail 5 V diambil dari **pin 5V devkit**, bukan dari breakout. Tidak ada rangkaian AC 220 V / HLK. Daya didistribusikan ke **Rail 5 V** dan **Common GND** di perfboard.

```text
Charger HP (5 V >= 2 A)
  └── ESP32 DevKit USB-C (onboard)
        ├── Pin 5V ──► Rail 5 V (22 AWG) ──┬── Servo MG996R (5V, paralel Cap 1000 uF 16 V)
        │                                   ├── HC-SR04 (VCC 5V)
        │                                   └── ESP32 CPU/WiFi
        ├── Pin 3V3 ────────────────────────┬── DS3231 RTC (3V3)
        │                                   └── HX711 + Load Cell (3V3)
        └── Pin GND ──► Common GND Rail ──── Semua komponen (Cap-, Servo, HC-SR04, R2 2kΩ, ESP32, DS3231, HX711)
```

> **STATUS: PROVISIONAL — belum dites.** Jalur direct-to-DevKit (charger → USB-C onboard → pin 5V) baru diusulkan ("on paper sama seperti adapter"), belum diverifikasi di device. Rating jalur arus board/USB-C belum diketahui — board hanya disebut "30-Pin" tanpa model. Angka `5 V >= 2 A` berasal dari konfigurasi breakout USB-C lama yang dites, bukan jalur baru ini. Jangan anggap wiring ini final sampai tes konfigurasi baru dan rating board terverifikasi.

---

### 2. Spesifikasi Daya Khusus Servo & Sensor Ultrasonic (HC-SR04)

| Komponen | Tegangan | Jalur Daya & Sinyal | Pertimbangan Desain & Proteksi |
| :--- | :--- | :--- | :--- |
| **Servo MG996R**<br>*(Aktuator Gerbang)* | `5 V`<br>(Stall ~1,5–2 A) | `5V` & `GND` ← Rail 5 V (pin 5V devkit)<br>`SIG` ← ESP32 `D13` (PWM 50 Hz) | **Tidak boleh dicatu dari pin 3V3** (arus regulator onboard tidak cukup untuk stall servo). Memakai kawat tebal & pendek (`22 AWG`) + kapasitor **`1000 µF 16 V` dipasang PARALEL** di `V+` & `GND` servo untuk meredam lonjakan arus agar ESP32 tidak reset (*brownout*). |
| **HC-SR04**<br>*(Sensor Stok Hopper)* | `5 V`<br>(`ECHO` → `3,33 V`) | `VCC` & `GND` ← Rail 5 V<br>`TRIG` ← `D5`<br>`ECHO` → `1k/2k` → `D18` | Sensor membutuhkan `5 V` agar stabil, sehingga pulsa `ECHO` keluar di `5 V`. Karena GPIO ESP32 maksimal `3,3 V`, dipasang **pembagi tegangan seri**: `ECHO → R1 (1 kΩ) → simpul (D18) → R2 (2 kΩ) → GND`, sehingga `Vout = 5 × 2k / (1k + 2k) ≈ 3,33 V`. |
| **ESP32 DevKit**<br>*(30-Pin)* | `5 V → 3,3 V` | `USB-C (onboard)` ← Charger 5V<br>`Pin 5V` → Rail 5 V<br>`GND` ← Common GND | Regulator onboard menurunkan `5 V` ke `3,3 V` untuk CPU & Wi-Fi, sekaligus mencatu `DS3231` dan `HX711` lewat pin `3V3` (arus kecil `<5 mA`, level logika langsung cocok `3,3 V`). Rail 5V servo/sensor diambil dari pin `5V` devkit. |

> **Aturan Keamanan Daya:**
> 1. Semua `GND` wajib tersambung ke satu rail *Common Ground* agar sinyal PWM, ECHO, I2C, dan HX711 memiliki referensi `0 V` yang sama.
2. Jangan pernah mencolok dua sumber daya ke devkit bersamaan (mis. USB laptop + charger) — satu USB-C saja; jangan sambungkan sumber 5V eksternal ke pin `5V` saat devkit sudah dicatu dari USB-C.

---

## Bagian 2: Sistem Jam Makan & Mapping Sampling (Embedded ↔ Pervasive)

### 3. Pembagian Peran: Embedded vs Pervasive

**Sisi Embedded (ESP32 Firmware)**
- Menjaga waktu lokal *offline* memakai **DS3231** (I2C `0x68`, baterai `CR2032`), disinkronkan NTP (WIB `UTC+7`) saat *online*.
- Mengeksekusi siklus *dispense* (Servo `D13` buka `80°` → target `15.0 g` + timbang HX711) serta menyimpan antrean **FIFO 16 slot di RAM (*volatile on power loss*)** saat Wi-Fi putus.

**Sisi Pervasive (Backend Next.js + Supabase)**
- Menyimpan dan menyajikan jadwal aktif per perangkat (`GET /api/device/schedules`).
- Menerima *heartbeat* sensor berkala dan catatan sesi makan (`POST` / `PATCH`) via HTTPS dengan header `X-Device-Key`.
- Menghitung **baseline & severity** (`reclassify_feedings`), menampilkan grafik di Dashboard, serta mengirim **Notifikasi**.

---

### 4. Mapping Sesi Makan & Sampling Data (Kontrak API Aktual)

| Tahap / Event | Waktu & Pemicu Sampling | Sensor & Pemrosesan (Embedded) | Endpoint & Payload (Pervasive) |
| :--- | :--- | :--- | :--- |
| **1. Sync Jadwal** | Saat *boot* & berkala saat Wi-Fi terhubung | Simpan daftar jadwal aktif ke NVS Flash agar tetap jalan saat *offline*. | `GET /api/device/schedules`<br>Respon: `[{ id, feed_time: "HH:MM" }]` |
| **2. Heartbeat & Stok Berkala** | Setiap **30 detik** (`HEARTBEAT_MS = 30000`) | **HX711:** berat mangkuk (`bowl_weight_g`, median).<br>**HC-SR04:** median 20 bacaan (`>60 ms/read`) → `hopper_level_pct` (`0–100%`). | `POST /api/device/readings`<br>Body: `{ bowl_weight_g, hopper_level_pct }`<br>*(Body `{}` sah untuk update `last_seen_at`)* |
| **3. Mulai Sesi Makan (Dispense)** | Saat jam **DS3231** melewati `feed_time` & sesi hari ini belum jalan (`≤ 6 sesi/hari`) | Servo `D13` buka `80°` → HX711 sampling `~10 Hz` (median) hingga berat mencapai target `15.0 g` (early cutoff `1.5 g`, max `6 s`) → Servo tutup `0°` → settle `1 s` → catat `dispensed_g`. *(Bench PF-B1: 45° & 65° bridging/tidak konsisten; 80° menghasilkan 16.38 g dalam 6001 ms [1× run, kena cap 6 s + overshoot ~4 g]; repeatability & uji no-flow masih terbuka.)* | `POST /api/device/feedings`<br>Body: `{ schedule_id, scheduled_at (ISO 8601 WIB), dispensed_g }`<br>Respon `201`: `{ id, status }` |
| **4. Akhir Sesi (Ukur Sisa)** | **30 menit** setelah *dispense* selesai | HX711 baca berat sisa di mangkuk (`leftover_g`, median; validasi `leftover_g <= dispensed_g`). | `PATCH /api/device/feedings/[id]`<br>Body: `{ leftover_g }`<br>Backend jalankan `reclassify_feedings()` → status & Notifikasi. |

---

### 5. Aliran Data & Perilaku Saat Offline

```text
[HX711 (10/80 Hz)] ──► Scale (median) ──────┐
[HC-SR04 (>60 ms)] ──► Hopper Level (%) ────┼──► Feeding Cycle ──► Servo (D13)
[DS3231 (1 detik)] ──► Clock ──► Scheduler ─┘         │
                                                      ▼
                                        [Buffer FIFO 16 Slot (RAM, volatile)]
                                                      ▼
                                        API Client (HTTPS + X-Device-Key)
                                                      │
                                                      ▼
                                        Server (Vercel + Supabase) ──► Dashboard & Notifikasi
```

- **Kenapa hanya satu buffer?** Karena tiap jalur sensor hanya memiliki 1 *consumer* dengan laju (*rate*) yang seimbang, sehingga tidak perlu *shared buffer* antar-sensor.
- **Saat Wi-Fi Putus:** Scheduler tetap memicu sesi makan tepat waktu dari DS3231 (memakai jadwal yang di-cache di NVS). Rekaman sesi (tahap 3 beserta `scheduled_at` WIB asli; `leftover_g` dibiarkan `NULL` saat replay offline) masuk ke **antrean FIFO 16 slot di RAM (*volatile* jika daya mati mendadak)**, lalu dikirim berurutan saat ESP32 berhasil *reconnect* (backoff 30 detik, dedup HTTP `409`).
