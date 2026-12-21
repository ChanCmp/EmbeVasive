# PawFeeder (EmbeVasive)

IoT smart pet feeder web dashboard and ESP32 firmware for appetite tracking, feeding schedules, and hopper stock monitoring. Supports multi-device / multi-pet (one account → many feeders, one feeder → one pet profile), a Captive Portal + 6-digit reverse-claim pairing flow (no onboard display or QR needed), and full Indonesian / English (`ID` / `EN`) UI switching.

## Screenshots

### Desktop

![PawFeeder Dashboard](docs/screenshots/dashboard-desktop.png)

| Feeding History | Feeding Schedule |
| :---: | :---: |
| ![Feeding History](docs/screenshots/history-desktop.png) | ![Feeding Schedule](docs/screenshots/schedule-desktop.png) |

### Mobile

| Mobile Dashboard | Mobile Notifications |
| :---: | :---: |
| <img src="docs/screenshots/dashboard-mobile.png" alt="Mobile Dashboard" width="280" /> | <img src="docs/screenshots/notifications-mobile.png" alt="Mobile Notifications" width="280" /> |

## Downloads

Pre-packaged archives are available under **[Releases](https://github.com/ChanCmp/EmbeVasive/releases)**:

- `pawfeeder-v1.5.0.zip` - Full bundle (app, backend, database SQL, firmware, docs) without `node_modules`, `.next`, or secrets.

## Project Structure

```text
app/                Next.js 16 App Router pages and /api/* route handlers
backend/            API logic, device/user auth, and Supabase server client
frontend/           UI components, views, i18n (ID/EN), API client, and mock adapter
shared/             Shared domain logic (appetite severity & baseline)
database/           Supabase schema.sql, seed.sql, and migration scripts
firmware/pawfeeder/ Production ESP32 sketch (pawfeeder.ino)
scripts/            Domain unit check (npm test)
```

## Requirements

**Software**
- Node.js 20.9+ (20 LTS recommended)
- Supabase project (for live database & ESP32 pairing)
- Arduino IDE / CLI + ESP32 board core 4.0+ (only needed if re-flashing; libraries: `RTClib`, `HX711`, `ArduinoJson` v7, `ESP32Servo`)

**Hardware**
- ESP32 DevKit flashed with `firmware/pawfeeder/pawfeeder.ino`
- 2.4 GHz WiFi network (a phone hotspot works best for demos to avoid LAN/AP isolation)
- Phone or secondary device to open the `PawFeeder-XXXX` captive portal

**Wiring Pinout**

| Component | ESP32 Pin | Notes |
| :--- | :--- | :--- |
| `BOOT` Button | `GPIO 0` | Hold 5s to clear WiFi/pairing config |
| Status LED | `GPIO 2` | Onboard blue LED |
| HC-SR04 (`TRIG` / `ECHO`) | `GPIO 5` / `GPIO 18` | Use a 1k/2k voltage divider on `ECHO` (3.3V) |
| HX711 (`DT` / `SCK`) | `GPIO 25` / `GPIO 26` | Bowl load cell |
| RTC DS3231 (`SDA` / `SCL`) | `GPIO 21` / `GPIO 22` | I2C |
| MG996R dropper servo (signal) | `GPIO 13` | Feeding actuator; dari rail 5V yang SAMA dengan ESP32 (satu sumber, common GND, bulk decoupling dekat servo). **PROVISIONAL (belum dites):** jalur baru charger → USB-C onboard → pin 5V devkit; rating jalur arus board/USB-C belum diverifikasi. Angka ≥2A berasal dari konfigurasi breakout lama; rekomendasi ≥3A karena stall servo 1,5–2A plus beban WiFi ESP32 |

## Getting Started

### 1. Install dependencies

```bash
npm install
npm test
```

### 2. Configure `.env.local`

Copy `.env.example` to `.env.local`.

**Live mode (Supabase + ESP32):**
1. For a fresh database, run `database/schema.sql` in the Supabase SQL Editor (optionally `database/seed.sql` for sample records). If upgrading an existing database, run the migrations in order:
   1. `database/migrate-pairing-code.sql` (if upgrading from pre-pairing-code schema)
   2. `database/migrate-multi-device.sql`
   3. `database/migrate-device-archive.sql`
   4. `database/migrate-reverse-pair.sql`
   5. `database/migrate-rate-limit.sql`
   6. `database/migrate-reclassify-target.sql`
   7. `database/migrate-v1.5.0.sql` — idempotent v1.0.0→v1.5.0 upgrade (schedule-links RPC, unpair, pair, RLS rate-limit); safe to re-run. Do NOT re-run steps 2–6 on an already-migrated DB (they abort on existing columns/rows).
2. Make sure Email auth is enabled in Supabase Authentication.
3. Fill in `.env.local` from *Project Settings -> API*:

```env
SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...

NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...

NEXT_PUBLIC_USE_MOCK=false
```

**Mock mode (UI only, no database or hardware):**

```env
NEXT_PUBLIC_USE_MOCK=true
```

### 3. Start the server

Local only:
```bash
npm run dev
```

For ESP32 LAN demo (must bind to `0.0.0.0`):
```bash
npx next dev -H 0.0.0.0 -p 3000
```

Or production build:
```bash
npm run build
npx next start -H 0.0.0.0 -p 3000
```

Check your machine's LAN IP (`ipconfig` on Windows, `ifconfig` on macOS/Linux) so you have `http://<HOST_IP>:3000`, and allow inbound TCP port `3000` in your firewall.

## ESP32 Pairing Flow

1. Sign in at `http://localhost:3000/login`, open **Devices / Perangkat**, and generate a **6-digit pairing code**.
2. Power on the ESP32. Unpaired devices (or after holding `BOOT` for 5 seconds) blink rapidly and broadcast an AP named `PawFeeder-XXXX` (password: `pawfeeder-setup`).
3. Connect your phone to `PawFeeder-XXXX` using password `pawfeeder-setup` (temporarily disable mobile data if the portal does not pop up) and open `http://192.168.4.1/`.
4. Select your 2.4 GHz WiFi, enter the WiFi password, the 6-digit pairing code, and the dashboard URL (`http://<HOST_IP>:3000` or your HTTPS production URL — HTTPS uses the built-in Mozilla CA bundle).
5. Submit. Once connected and claimed, the status LED turns solid and the device appears online in the dashboard.

## ESP32 Reference

**Status LED (`GPIO 2`)**
- Fast blink (`150 ms`): AP provisioning mode (`PawFeeder-XXXX`)
- Medium blink (`400 ms`): Connecting to WiFi / claiming device
- Solid on: Online and paired
- Slow blink (`1500 ms`): Offline, retrying WiFi

**Serial Monitor (`115200 baud`)**
- `reset` - Clear NVS pairing config and re-enter AP mode
- `t` / `tare` - Tare HX711 scale, save offset to NVS (skipped when the load cell is absent)
- `c` / `calibrate` - Calibrate HX711 against the `25.1 g` reference weight
- `n` / `ntp` - Force an NTP sync (also sets the DS3231)
- `status` - Print WiFi, AP mode, device id, RTC, HX711, and NTP state
- `help` - List available commands

**Power & Sampling Mapping**
- [Power & Mapping Sampling](3EB0ED8D3FEE65A3AA7EB7-PawFeeder_Power_dan_Mapping_Sampling.md) — single-source 5V USB-C architecture, servo/HC-SR04 wiring, and the embedded ↔ pervasive sampling contract.

## License

Released under the MIT License. See [LICENSE](LICENSE) for the full text.
