# Technical Documentation — PawFeeder

**Project:** PawFeeder — IoT-Based Automated Cat Feeder with Weight-Based Portioning & Appetite Anomaly Detection  
**Course:** CE631L Embedded System Design Lab  
**Institution:** Computer Engineering Study Program, Universitas Multimedia Nusantara (UMN)  
**Target Audience:** Engineers / Developers (*Hardware, Firmware, & Backend*)

---

## Table of Contents

1. [Overview, Architecture & Physical Unit Photos](#1-overview-architecture--physical-unit-photos)
2. [Bill of Materials (BOM)](#2-bill-of-materials-bom)
3. [Power Circuit Design & Wiring Map (1 Pin = 1 Wire)](#3-power-circuit-design--wiring-map-1-pin--1-wire)
4. [Mechanical Design, Component Placement & Packaging](#4-mechanical-design-component-placement--packaging)
5. [Firmware Structure (`pawfeeder.ino`) & Offline Buffer](#5-firmware-structure-pawfeederino--offline-buffer)
6. [Data Flow, Sampling Mapping, API Contract & Network Security](#6-data-flow-sampling-mapping-api-contract--network-security)
7. [Hardware Test & Calibration Logs](#7-hardware-test--calibration-logs)
8. [Error Codes & Firmware Diagnostics](#8-error-codes--firmware-diagnostics)
9. [Maintenance, Re-Flash Procedure & Improvement Roadmap](#9-maintenance-re-flash-procedure--improvement-roadmap)

---

## 1. Overview, Architecture & Physical Unit Photos

### 1.1 System Goals & Responsibility Split
PawFeeder automates dry kibble dispensing based on schedule and actual dispensed weight (`15 g`), monitors remaining food stock inside the hopper, and detects early appetite drops by comparing dispensed portions (`dispensed_g`) against remaining leftovers 30 minutes post-meal (`leftover_g`).

- **Embedded Side (ESP32 Firmware):** Maintains accurate offline local time via **DS3231 RTC** (`I2C 0x68`, `CR2032` battery), reads bowl weight (**HX711 + 1 kg Load Cell**) and hopper stock distance (**HC-SR04**) with median filtering, drives the **MG996R Servo** (`0° closed ↔ 80° open`), stores up to **8 active schedules** in NVS Flash, queues offline meal records in an **Offline Buffer (16-slot RAM)**, and serves a **Captive Portal** (`PawFeeder-XXXX`, `192.168.4.1`).
- **Pervasive Side (Next.js on Vercel + Supabase PostgreSQL):** Stores feeding schedules and pet profiles, ingests periodic heartbeats and feeding session records over HTTPS (`X-Device-Key`), computes appetite baselines (`reclassify_feedings()`), serves the web dashboard (`https://pawfeeder-ten.vercel.app`), and delivers **Notifications**.

### 1.2 Physical Unit Photos

| Front View (Hopper, Chute, Servo, Bowl) | Rear View (Perfboard, Modules, Wiring) |
| :---: | :---: |
| ![PawFeeder Front View](hardware/enclosure-front.jpg) | ![PawFeeder Rear View](hardware/enclosure-rear.jpg) |

*(Ensure the `hardware/` folder containing `enclosure-front.jpg` and `enclosure-rear.jpg` resides in the same directory when rendering or exporting this document.)*

### 1.3 System Workflow Diagram

```text
+------------------------+     DT/SCK · ECHO · I2C     +-------------------------+     Weight & trigger   +--------------------------+
| 1. Hardware Sensors    | --------------------------> | 2. ESP32 Processing     | ---------------------> | 3. Cycle & Buffer        |
| HX711 (1 kg Load Cell) |                             | Median filter (g / %)   |                        | Execute kibble dispense  |
| HC-SR04 & DS3231 RTC   |                             | Offline clock & sched   |                        | Offline Buffer (16 slot) |
+------------------------+                             +-------------------------+                        +------------+-------------+
                                                                                                                       |           |
                                                                           Wi-Fi HTTPS (POST / PATCH + X-Device-Key)   |           | PWM (D13)
                                                                      +------------------------------------------------+           |
                                                                      |             GET /api/device/schedules (dashed)             |
                                                                      |    +-------------------------------------------+           |
                                                                      v    |                                           |           v
+------------------------+    Telemetry & alerts       +-------------------------+                                     | +--------------------------+
| 6. Web & Notifications | <-------------------------- | 5. Backend & Supabase   | ------------------------------------+ | 4. MG996R Servo          |
| Dashboard & settings   | --------------------------> | Next.js API (Vercel)    |                                       | Rotary gate (PWM D13)    |
| Anomaly & stock alerts |     Schedules & pairing     | PostgreSQL + RPC        |                                       | 0° closed <-> 80° open 5V|
+------------------------+                             +-------------------------+                                       +--------------------------+
```

---

## 2. Bill of Materials (BOM)

| No | Component | Technical Specification | Qty | Function |
| :-: | :--- | :--- | :-: | :--- |
| 1 | **ESP32 DevKit** | 30-pin (`ESP32-D0WD-V3`), `3.3 V` logic, 2.4 GHz Wi-Fi | 1 | Main controller, scheduler, & HTTPS communication |
| 2 | **DS3231 RTC Module** | I2C `0x68` (EEPROM `0x57`), `CR2032` backup battery | 1 | Accurate offline local timekeeping |
| 3 | **HX711 + Load Cell** | 24-bit ADC + `1 kg` strain-gauge Load Cell | 1 set | Measures bowl weight (`dispensed_g` & `leftover_g`) |
| 4 | **HC-SR04** | `5 V` ultrasonic sensor, `2–400 cm` effective range | 1 | Measures food surface height in the hopper (%) |
| 5 | **MG996R Servo** | Metal gear, `5 V`, `50 Hz` PWM, `~1.5–2 A` stall current | 1 | Rotary food gate actuator (`0°` closed ↔ `80°` open) |
| 6 | **Electrolytic Capacitor** | `1000 µF 16 V` | 1 | Parallel bulk decoupling on servo `5 V / GND` (prevents brownout) |
| 7 | **Voltage Divider Resistors** | `R1 = 1 kΩ`, `R2 = 2 kΩ` (`1/4 W`) | 1 set | Steps HC-SR04 `ECHO` signal down from `5 V` to `~3.33 V` |
| 8 | **USB-C Breakout** | `VCC` & `GND` pads + `5 V ≥ 2 A` phone charger (**USB-A to USB-C** cable) | 1 set | Single power supply without AC 220 V / HLK modules |
| 9 | **Perfboard & Wiring** | `9 × 15 cm` perfboard, `22 AWG` wire (servo power), pin headers + `VIN` jumper | 1 set | Permanent soldered circuit assembly |
| 10 | **Enclosure & Mechanics** | Blue **PLA** 3D Print (*Main Body*, *Servo Bracket*, *Rotor*, bowl platform) | 1 set | Fixed housing & physical separation of electronics from food |

---

## 3. Power Circuit Design & Wiring Map (1 Pin = 1 Wire)

### 3.1 Single-Source Power Architecture (`5 V ≥ 2 A`)
The entire system is powered by **a single USB-C cable** (must be a **USB-A to USB-C** cable connected to a standard `5 V ≥ 2 A` wall adapter — bench unit tested with `OPPO OP92JAEH 5.0 V / 2.0 A`; `≥ 3 A` is recommended for long-term headroom above MG996R stall + ESP32 Wi-Fi peaks — because the simple USB-C breakout lacks `5.1 kΩ` pull-down resistors on the CC pins required for USB-C PD negotiation).

```text
Phone Charger (5 V >= 2 A, USB-A to USB-C cable)
  └── USB-C Breakout (VCC & GND)
        ├── 5 V Rail (short 22 AWG wire for Servo)
        │     ├── 1000 uF 16 V Capacitor (parallel: + to 5 V, - to GND near Servo)
        │     ├── MG996R Servo (5 V VCC, Red wire)
        │     ├── HC-SR04 (5 V VCC)
        │     └── VIN Jumper (2-pin) ──► ESP32 VIN ──► 3V3 Regulator ──┬── DS3231 (3.3 V VCC)
        │                                                              └── HX711  (3.3 V VCC)
        └── Common GND Rail (all module GNDs & capacitor negative lead must share GND)
```

### 3.2 Power Specification & Protection Considerations
1. **Servo Inrush/Stall Protection (`1000 µF 16 V` + `22 AWG`):** MG996R stall current reaches `1.5–2 A`. The servo is powered directly from the `5 V` rail (not from an ESP32 pin) via short `22 AWG` wire with a parallel **`1000 µF 16 V`** capacitor across `V+ / GND` to prevent `ESP_RST_BROWNOUT`.
2. **HC-SR04 `ECHO` Logic-Level Protection (`1 kΩ / 2 kΩ`):** HC-SR04 runs at `5 V` and outputs a `5 V` `ECHO` pulse, while ESP32 GPIO pins are rated for `3.3 V` max. A series voltage divider `ECHO → R1 (1 kΩ) → D18 → R2 (2 kΩ) → GND` steps the signal down to:
   $$V_{\text{out}} = 5\text{ V} \times \frac{2\text{ k}\Omega}{1\text{ k}\Omega + 2\text{ k}\Omega} \approx 3.33\text{ V}$$
3. **`3.3 V` Supply for DS3231 & HX711:** Current draw is `< 5 mA`, well within the ESP32 onboard `3V3` regulator limit, with native `3.3 V` logic levels.
4. **`Common GND` & `VIN Jumper` Rule:** All modules must share one `Common GND`. **Never plug in a laptop USB cable while the `5 V` breakout charger is connected** with the `VIN` jumper installed (prevents back-feeding).

### 3.3 Complete ESP32 Pinout Map (`pawfeeder.ino` L33–L41)

| Module | Module Pin | ESP32 Pin | Power Supply | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **HX711** | `DT` / `SCK` | `D25` / `D26` | `3V3` & `GND` | 24-bit serial ADC |
| **Load Cell (1 kg)** | `Red` / `Black` / `White` / `Green` | To HX711: `E+` / `E-` / `A-` / `A+` | From HX711 | `B+`, `B-` unused |
| **HC-SR04** | `TRIG` / `ECHO` | `D5` / `D18` (via `1k/2k`) | `5 V` Rail & `GND` | `ECHO` stepped down to `~3.33 V` |
| **DS3231 RTC** | `SDA` / `SCL` | `D21` / `D22` | `3V3` & `GND` | I2C `0x68` (EEPROM `0x57`) |
| **MG996R Servo** | `Orange (SIG)` / `Red` / `Brown` | `D13` / `5 V` Rail / `GND` | `5 V` Rail (`22 AWG`) | `50 Hz` PWM, `0°` closed ↔ `80°` open |
| **BOOT Button** | Onboard | `GPIO 0` | Internal Pull-up | Hold `≥ 5 s` → reset Wi-Fi & pairing |
| **Status LED** | Onboard | `GPIO 2` | Onboard | 4 connection-status blink patterns |

---

## 4. Mechanical Design, Component Placement & Packaging

### 4.1 Four Physical Zones of the 3D-Printed Body (Blue PLA)
1. **Hopper Zone (Top):** Rectangular dry-kibble container with a removable lid. The **HC-SR04** sensor mounts into a dedicated slot on the lid facing straight down at the food surface, with a wire notch along the lid edge.
2. **Gate & Chute Zone (Middle):** Angled chute guides kibble from the bottom of the hopper into the center of the bowl. The **MG996R Servo** bolts rigidly onto a 3D-printed side bracket to rotate the rotor gate (`Ø 36 mm`, `0°` closed ↔ `80°` open).
3. **Scale & Bowl Zone (Front Bottom):** Circular 3D-printed platform mounted atop the load cell; a removable clear bowl rests on the platform so it can be washed without wetting the electronics.
4. **Electronics & Wiring Zone (Rear):** A single green **perfboard (`9 × 15 cm`)** mounted vertically on the rear side of the body holds the ESP32, DS3231, HX711, `1000 µF` capacitor, `1k/2k` divider, and USB-C breakout — physically isolated from the food chute.

### 4.2 Component Placement & Cable Routing

| Subsystem | Physical Location | Mounting Method | Cable Routing |
| :--- | :--- | :--- | :--- |
| **HC-SR04** | Top hopper lid (facing downward) | Lid slot mount | 4 jumper wires routed through lid edge notch to rear perfboard |
| **MG996R Servo** | Side of dispense chute | 3D-printed bracket + screws | 3 servo wires routed to bottom of perfboard (near `1000 µF` cap) |
| **Load Cell + Bowl** | Front base of body | Circular 3D-printed platform + screws | 4 load cell wires (`Red/Black/White/Green`) to HX711 `E+/E-/A-/A+` |
| **ESP32, DS3231, HX711** | Rear of body | Vertically mounted soldered perfboard | Permanent soldered traces + pin headers |
| **5 V Power Input** | Rear of perfboard | USB-C Breakout → `5 V` Rail | 1 **USB-A to USB-C** cable from `5 V ≥ 2 A` adapter |

### 4.3 Physical Dimensions & Mechanical Specifications

| Parameter | Value | Notes |
| :--- | :--- | :--- |
| Body & mechanical material | **PLA** (Blue 3D Print) | *Main body*, *servo bracket*, *rotor*, *bowl platform* |
| Outer *Main Body* dimensions (W × D × H) | **`8.0 × 12.8 × 18.2 cm`** | Measured from STL model (`80 × 128 × 182 mm`) |
| Upper hopper rim → rotor neck | `6.8 × 6.8 cm` → `4.0 × 4.0 cm` | Top rotor surface to upper rim distance `~6.0 cm` |
| Full kibble surface → HC-SR04 sensor | **`~5.08 cm`** (`5.076 cm` median) | Measured on physical bench test (`hcsr04_burst20_full.csv`) |

---

## 5. Firmware Structure (`pawfeeder.ino`) & Offline Buffer

Primary file: [`firmware/pawfeeder/pawfeeder.ino`](../firmware/pawfeeder/pawfeeder.ino)

### 5.1 Core Function Map & Line Locations

| Function | Line | Responsibility |
| :--- | :-: | :--- |
| `setup()` | `L811` | Initializes Serial (`115200`), I2C DS3231, HX711, Servo (`D13`), HC-SR04 pins, LED & `BOOT` button, enables `secure.useBuiltinCACertBundle()` (TLS HTTPS), then calls `loadConfig()`. |
| `loop()` | `L863` | Checks `BOOT ≥ 5 s` (`L866`), updates LED pattern, serves Captive Portal in AP mode, or runs `runFeedingCycle()` and `30 s` heartbeat (`L917`). |
| `loadConfig()` / `saveConfig()` / `clearPairingConfig()` | `L114` / `L135` / `L151` | Reads/writes/clears **ESP32 NVS (`Preferences`)**. Namespace `"pawfeeder"` stores `ssid`, `pass`, `api_key`, `api_url`, `device_id`; namespace `"calib"` stores HX711 `offset` & `scale`. |
| `enterProvisioningMode()` / `portalPairPost()` / `claimToBackend()` | `L308` / `L442` / `L275` | Starts AP `PawFeeder-XXXX` (password `pawfeeder-setup`) + Captive Portal `192.168.4.1`, tests Wi-Fi connection, then sends `POST /api/device/pair` (6-digit code + MAC) → saves `api_key`. |
| `bowlWeight()` / `hopperPct()` | `L617` / `L623` | `bowlWeight()` reads grams from HX711. `hopperPct()` reads HC-SR04 (20-sample median × `65 ms` in a static array) and converts distance in cm to stock percentage. |
| `fetchSchedules()` | `L560` | Calls `GET /api/device/schedules` (`X-Device-Key`, max **8 active schedules**) and persists them to NVS Flash for offline execution. |
| `enqueueOfflineFeed()` / `flushOfflineQueue()` | `L586` / `L597` | Buffers unsent feeding sessions into the 16-slot RAM FIFO when offline and replays them sequentially on reconnect (`201` / `409` pops entry). |
| `runFeedingCycle()` | `L653` | Checks DS3231 time → reads `before` → opens servo `0° → 80°` until target `15 g` (max `6 s` safety cap) → closes `0°` → `1 s` settle delay → reads `after` → `POST /api/device/feedings`. At **+30 minutes** (`L732`), weighs leftovers → `PATCH /api/device/feedings/{id}`. |
| `updateStatusLed()` | `L191` | 4 `GPIO 2` blink patterns: `150 ms` (AP), `400 ms` (connecting Wi-Fi), solid on (Online), `1500 ms` (Offline). |
| `handleCommand()` | `L771` | Serial Monitor command parser: `t`/`tare`, `c`/`calibrate`, `n`/`ntp`, `status`, `reset`, `help`. |

### 5.2 Single-Buffer Design (*16-Slot Offline Buffer*) & Design Constraints
- **Why only one buffer:** Every sensor path (`HX711`, `HC-SR04`, `DS3231`) has a single consumer with matched rates on the ESP32; buffering is only needed at the **ESP32 → Wi-Fi** boundary.
- **Offline behavior:** Schedules (up to 8) are persisted in **NVS Flash** so meals still dispense on time via DS3231 when Wi-Fi is down. Session records are held temporarily in the **Offline Buffer (16 slots in RAM, *volatile*)** and automatically replayed once Wi-Fi recovers (`201` or duplicate `409` pops the entry).
- **Volatile trade-off:** If power is lost before Wi-Fi reconnects, unsent entries in RAM are lost (food was already dispensed). Replayed offline sessions are sent with `leftover_g = NULL` so they do not corrupt the 30-minute appetite baseline.

---

## 6. Data Flow, Sampling Mapping, API Contract & Network Security

### 6.1 Embedded-to-Pervasive Sampling Mapping

```text
[HX711 (~10 Hz)]   ──► Bowl Scale (median) ────┐
[HC-SR04 (>60 ms)] ──► Hopper Level (%) ───────┼──► Feeding Cycle ──► MG996R Servo (D13)
[DS3231 (1 Hz)]    ──► Offline Clock (WIB) ────┘         │
                                                         ▼
                                          [16-Slot Offline FIFO (RAM, volatile)]
                                                         ▼
                                          API Client (HTTPS + X-Device-Key)
                                                         │
                                                         ▼
                                          Server (Vercel + Supabase) ──► Dashboard & Notifications
```

- **Sampling & Filtering:** **DS3231** tracks local WIB (`UTC+7`) time at `1 Hz` (NTP-synced when online); **HX711** samples at `~10 Hz` with median filtering during dispense (target `15.0 g`, early cutoff `1.5 g`, `6 s` safety cap, `1 s` settle delay) and at `+30 min` for `leftover_g`; **HC-SR04** takes a 20-sample median (`> 60 ms` per reading, `65 ms` interval) for `hopper_level_pct` (`0–100%`).
- **Offline Replay:** When Wi-Fi drops, scheduled feedings still execute on time from NVS-cached schedules. Session records (`POST /api/device/feedings` with original WIB `scheduled_at`; `leftover_g = NULL` on replay) queue in the **16-slot RAM FIFO** and flush sequentially on reconnect (`30 s` retry backoff, `HTTP 409` deduplication).

### 6.2 API Contract & Network Security

| Stage / Event | Trigger & Sampling | Embedded Processing | Method, Endpoint & Payload |
| :--- | :--- | :--- | :--- |
| **0. Provisioning** | AP mode (unpaired) | Captive Portal `192.168.4.1` → NVS `"pawfeeder"` | `POST /api/device/pair` · `{ pairing_code, mac_address }` → `{ api_key, device_id }` |
| **1. Schedule Sync** | On boot & periodic (1 min) | Cache up to 8 active schedules to NVS Flash | `GET /api/device/schedules` → `[{ id, feed_time: "HH:MM" }]` |
| **2. Heartbeat & Stock** | Every **30 seconds** (`HEARTBEAT_MS = 30000`) | HX711 median (`bowl_weight_g`) + HC-SR04 20-sample median (`hopper_level_pct`) | `POST /api/device/readings` · `{ bowl_weight_g, hopper_level_pct }` (`{}` valid for `last_seen_at`) |
| **3. Session Start (Dispense)** | DS3231 passes `feed_time` | Servo `80°` → HX711 `~10 Hz` until `15.0 g` (early cutoff `1.5 g`, max `6 s`) → close `0°` → `1 s` settle → `dispensed_g` | `POST /api/device/feedings` · `{ schedule_id, scheduled_at (ISO 8601 WIB), dispensed_g }` → `201 { id, status }` |
| **4. Session End (+30 min)** | **30 minutes** post-dispense | HX711 median `leftover_g` (`<= dispensed_g`) | `PATCH /api/device/feedings/[id]` · `{ leftover_g }` → `reclassify_feedings()` → Dashboard & **Notifications** |

- **Security:** Full HTTPS TLS via `secure.useBuiltinCACertBundle()` (plain HTTP is allowed only for private LAN IPs during development). Header `X-Device-Key` is required on every request; **3× counted `HTTP 401`** responses trigger *auto-unpair* back into AP mode.

---

## 7. Hardware Test & Calibration Logs

Measured directly on the physical unit (`ESP32-D0WD-V3`, MAC `B4:BF:E9:05:CC:F8`, production `https://pawfeeder-ten.vercel.app`, `device_id = 3`):

| Test | Method & Parameters | Measured Result | Status |
| :--- | :--- | :--- | :-: |
| **DS3231 RTC** | I2C scan & 1 Hz sampling (61 s) | Detected at `0x68` (EEPROM `0x57`), `61/61` accurate (`delta = 1 s`), temp `23.25–23.50 °C`, `lost_power = 0` | **PASS** |
| **HC-SR04 Median-20** | 10 bursts × 20 samples (`65 ms` gap) | `200/200` valid, `0` outliers, `1256 ms/burst`. Distance: full `5.076 cm`, half `7.443 cm` | **PASS** |
| **HX711 NVS Calibration** | `97.5 g` glass container & zero check | `offset = -122637`, `scale = 1078.974 counts/g` saved in NVS `"calib"`; empty container reads **`0.013 g`** | **PASS** |
| **MG996R Servo & Portioning** | Angle sweep `45°`, `65°`, `80°` (target `15 g`) | `45°` jammed (`1.84 g`), `65°` inconsistent (`0.66–9.45 g`), **`80°` optimal (`16.38 g`, error `+1.38 g`)**. HX711 noise `+38.5%` while servo moves → **`1 s`** settle delay | **PASS** |
| **Power Stress Test** | 10 cycles Servo + Wi-Fi STA + HTTPS (`5 V 2 A` + `1000 µF`) | **`10/10` passed, `0` brownouts / `0` resets**, `free_heap` stable at `241–245 KB` | **PASS** |
| **Live Cloud Telemetry** | End-to-end Vercel + Supabase | 30 s heartbeats ingested into Supabase (`bowl_weight_g = 0.0 g`, `hopper_level_pct = 99.0%`) | **PASS** |

---

## 8. Error Codes & Firmware Diagnostics

### 8.1 ESP32 Negative HTTP Codes (`HTTPClient`, `esp32:esp32@4.0.0`)

| Code | Name (`HTTPClient`) | Cause | Action |
| :-: | :--- | :--- | :--- |
| `-1` | `HTTPC_ERROR_CONNECTION_REFUSED` | Invalid/empty URL, server down, firewall, or TLS failed to start | Verify URL (`https://pawfeeder-ten.vercel.app`) & internet access |
| `-2` | `HTTPC_ERROR_SEND_HEADER_FAILED` | TCP/TLS connection dropped while sending headers | Check `2.4 GHz` Wi-Fi stability |
| `-3` | `HTTPC_ERROR_SEND_PAYLOAD_FAILED` | Failed to transmit JSON payload | Feeding session is automatically queued in the Offline Buffer (16 slots) |
| `-4` | `HTTPC_ERROR_NOT_CONNECTED` | Network socket not connected | Wait for automatic Wi-Fi reconnect |
| `-5` | `HTTPC_ERROR_CONNECTION_LOST` | Connection lost mid-request/response | Check router; device retries automatically |
| `-6` / `-7` | `NO_STREAM` / `NO_HTTP_SERVER` | Invalid HTTP response / target is not an API server | Verify dashboard URL configured during pairing |
| `-8` | `HTTPC_ERROR_TOO_LESS_RAM` | Insufficient heap RAM for TLS session | Reboot device; monitor `free_heap` on Serial |
| `-9` / `-10` | `ENCODING` / `STREAM_WRITE` | Unsupported response encoding (e.g., router captive portal) | Ensure Wi-Fi network has direct internet access |
| `-11` | `HTTPC_ERROR_READ_TIMEOUT` | Server response timed out | Check Vercel/Supabase status & internet connection |

### 8.2 Backend HTTP Status Codes (`4xx` / `5xx`)

| Code | Meaning | Cause in PawFeeder | Handling |
| :-: | :--- | :--- | :--- |
| `400` | *Bad Request* | Invalid payload (`leftover_g > dispensed_g`, non-6-digit pairing code) | Run `t` (*tare*) if scale drifted; verify input |
| `401` | *Unauthorized* | Mismatched `X-Device-Key` or device was unpaired | After **3× counted `401`s**, ESP32 clears NVS & enters AP mode |
| `404` | *Not Found* | Device/schedule/pairing code not found or expired | Generate a fresh pairing code in the Devices menu |
| `409` | *Conflict* | Feeding at the same `scheduled_at` already exists (duplicate replay) | Firmware treats entry as synced & pops it from the buffer |
| `429` | *Too Many Requests* | Pairing rate limit exceeded | Wait briefly before retrying pairing |
| `500` / `503` | *Server / DB Unavailable* | Backend error or Supabase project is paused | Check server logs & restore the Supabase project |

### 8.3 Serial Monitor Diagnostic Messages (`115200 baud`)

| Log Message | Meaning | Action |
| :--- | :--- | :--- |
| `HX711 not ready` / `unready` | HX711 not ready; dispense falls back to fixed duration (`1.2 s`, logs `15.0 g` unmeasured, skips leftover) | Check solder joints & wiring on `DT` (`D25`), `SCK` (`D26`), `3V3`, `GND` |
| `Schedules truncated: N > 8` | Active schedules from web exceed `MAX_SCHEDS` (8) | Disable excess schedules in the web app so `≤ 8` remain active |
| `Offline FIFO full, dropping oldest` | RAM Offline Buffer is full (`> 16` sessions); oldest entry dropped | Restore `2.4 GHz` Wi-Fi connectivity |
| `401 x3 -> unpair recovery` | Credentials revoked by backend; NVS cleared & AP mode entered | Re-pair device via `PawFeeder-XXXX` |

---

## 9. Maintenance, Re-Flash Procedure & Improvement Roadmap

### 9.1 Re-Flash & Serial Calibration Commands (`115200 baud`)
- **Re-Flash Safety:** **Always unplug the USB-C wall charger** (or remove the **VIN Jumper**) before plugging a laptop USB cable into the ESP32. Set Arduino IDE **Upload Speed to `115200`** and close Serial Monitor before uploading.
- **Serial Monitor Commands:**
  - `t` / `tare` — zero the scale with an empty bowl (saved to NVS `"calib"`).
  - `c` / `calibrate` — calibrate scale factor using `REF_WEIGHT_G` (ensure `REF_WEIGHT_G` in firmware matches the physical reference weight used, e.g. `25.1 g` or `97.5 g`).
  - `n` / `ntp` — force an NTP sync to update the DS3231 RTC.
  - `status` / `reset` / `help` — print system state, clear NVS pairing config, or list commands.
- **Routine Care:** Replace the `CR2032` battery if `lost_power = 1`; clean the food chute and HC-SR04 sensor face dry.

### 9.2 Physical & Firmware Improvement Roadmap (Next Iteration)
1. **Rear Backplate Cover:** Add a lightly ventilated 3D-printed cover behind the perfboard with a cutout for the USB-C port to protect against accidental touch, dust, and splashes.
2. **Cable Strain Relief:** Add cable clips along the body for the HC-SR04 and load cell jumper wires so they are not pulled when opening the hopper lid.
3. **Non-Volatile Buffer:** Move the 16-slot offline queue from RAM to LittleFS/NVS so offline feeding history survives power outages.
