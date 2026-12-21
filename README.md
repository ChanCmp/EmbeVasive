# PawFeeder (EmbeVasive)

IoT smart pet feeder web dashboard and ESP32 firmware (`v2.0.0`) for weight-based dispensing (`15 g`), appetite-drop tracking, feeding schedules, and hopper stock monitoring. Supports multi-device / multi-pet (one account → many feeders, one feeder → one pet profile), a Captive Portal + 6-digit reverse-claim pairing flow (no onboard display or QR needed), offline NVS schedule execution + 16-slot RAM offline replay buffer, and full Indonesian / English (`ID` / `EN`) UI switching.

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

- `pawfeeder-v2.0.0.zip` - Full bundle (app, backend, database SQL, firmware, docs) without `node_modules`, `.next`, or secrets.

## Repository Contents

This repository contains the complete PawFeeder stack—Next.js web application, Supabase SQL schema/migrations, ESP32 production firmware, unit/syntax checks, and project documentation—organized into the following directories and files:

| Path | Description |
| :--- | :--- |
| `app/` | Next.js 16 App Router pages (`(dashboard)/`, `login/`), root layout, global styles, and `/api/*` HTTP route handlers. |
| `backend/` | Server-side API route logic (`routes/`), device/user authentication (`device-auth.js`), HTTP error helpers (`http.js`), data queries (`data.js`), and Supabase server client (`supabase.js`). |
| `frontend/` | React UI components (`components/`), data/mock adapters (`data/`), browser Supabase client (`supabase.js`), and i18n/formatting utilities (`utils/`). |
| `shared/` | Shared domain logic (`domain/`) used across frontend and backend for appetite baseline and severity classification. |
| `database/` | PostgreSQL `schema.sql`, sample `seed.sql`, and versioned SQL migration scripts (`migrate-*.sql`) for Supabase. |
| `firmware/` | ESP32 sketches: `firmware/pawfeeder/pawfeeder.ino` (production v2.0.0 firmware) and `firmware/demo/` (standalone demo sketch). |
| `docs/` | Project documentation and media: [`USER_MANUAL.md`](docs/USER_MANUAL.md) (end-user guide), [`TECHNICAL_DOCUMENTATION.md`](docs/TECHNICAL_DOCUMENTATION.md) (hardware, wiring, firmware, API, test logs, and diagnostics), `hardware/` (enclosure photos), and `screenshots/` (web UI captures). |
| `scripts/` | Automated checks: `check-severity.mjs` (`npm test` domain unit tests) and `check-syntax.mjs` (`npm run lint` syntax check). |
| `.github/workflows/` | GitHub Actions CI workflow definitions. |
| `3EB0ED8D3FEE65A3AA7EB7-PawFeeder_Power_dan_Mapping_Sampling.md` | Power rail architecture and embedded-to-pervasive sampling contract notes. |
| `RELEASE.md` | Release notes and changelog for PawFeeder releases (`v2.0.0` and earlier). |
| `package.json` / `package-lock.json` | Node.js dependencies and npm scripts (`dev`, `build`, `start`, `test`, `lint`). |
| `next.config.mjs` / `jsconfig.json` | Next.js framework configuration and JS path-alias settings. |
| `.env.example` | Environment variable template for Supabase credentials and mock/live mode selection. |
| `LICENSE` | MIT License text. |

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
| MG996R dropper servo (signal) | `GPIO 13` | Feeding actuator powered from the shared `5 V` rail via **USB-C Breakout → 5 V Rail** (`5 V >= 2 A` USB-A to USB-C supply, common GND, parallel `1000 µF 16 V` capacitor near servo; `10/10` cycles, `0` brownouts) |

## Getting Started

### 1. Install dependencies

```bash
npm install
npm test
npm run lint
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
- `c` / `calibrate` - Calibrate HX711 against `REF_WEIGHT_G`
- `n` / `ntp` - Force an NTP sync (also sets the DS3231)
- `status` - Print WiFi, AP mode, device id, RTC, HX711, and NTP state
- `help` - List available commands

## Documentation

- [User Manual](docs/USER_MANUAL.md) — end-user setup, pairing, dashboard usage, and quick troubleshooting.
- [Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md) — hardware BOM, power/wiring design, enclosure specs, firmware architecture, API contract, bench test logs, and error diagnostics.
- [Power & Mapping Sampling](3EB0ED8D3FEE65A3AA7EB7-PawFeeder_Power_dan_Mapping_Sampling.md) — single-source 5V USB-C breakout architecture, servo/HC-SR04 wiring, and embedded ↔ pervasive sampling contract.

## License

Released under the MIT License. See [LICENSE](LICENSE) for the full text.
