# Release Notes — EmbeVasive (PawFeeder) v2.0.0

Major production release consolidating firmware offline resilience, weight-targeted dispensing, per-minute schedule polling, hopper ultrasonic calibration, and production default endpoint configuration.

## Added
- **Offline RAM FIFO queue (`PF-M4`)**: 16-slot `OfflineFeed` queue in `firmware/pawfeeder/pawfeeder.ino` buffers failed/offline feeding POSTs with original WIB `scheduled_at` epoch and replays sequentially on reconnect (`201`/`409`/`400`/`404` pop, `<=0`/`>=500`/`401` retry with 30 s backoff).
- **NVS schedule persistence (`PF-M5`)**: 68-byte versioned `SchedBlob` stored in Preferences (`"scheds"`) so scheduled feeding survives cold boot without WiFi.
- **Weight-targeted dispense loop (`PF-L11`)**: HX711 feedback loop targeting `15.0 g` (`DISPENSE_EARLY_CUTOFF_G 1.5f`, `SERVO_MAX_OPEN_MS 6000`, `POST_CLOSE_SETTLE_MS 1000`, `SERVO_OPEN_ANGLE 80°`) with timed fallback when load cell is unready.
- **Ultrasonic 20-sample median burst (`PF-L12`)**: `hopperPct()` takes 20 HC-SR04 pings spaced by `65 ms` and computes median distance to suppress transient spikes.

## Changed & Fixed
- **Per-minute schedule polling + NVS wear protection (`PF-M6`)**: replaced 15-minute `SCHED_FETCH_MS` polling with minute-of-day `lastSchedMinute` (`0..1439`) gate set before fetch, post-fetch `nowWib()` re-read (safe in NTP-only mode) before midnight `dayKey` rollover, reset to `-1` on pair/unpair, `Serial` log on non-200 fetch, and `memcmp` dirty-check so `saveSchedulesNvs()` writes only when schedules change.
- **Offline & leftover hardening (`PF-B2`)**: live feeding POST now enqueues `401` responses into `offQueue` (incrementing `consecutiveUnauthorized`); leftover `PATCH` clears `pending[]` only on terminal codes (`200`, `400`, `404`) and retries on `<=0`, `>=500`, or `401`.
- **Hopper calibration (`PF-B3`)**: updated `HOPPER_EMPTY_CM` from `20.0f` to `18.2f` matching measured physical tank height.
- **Production default API URL**: updated `DEFAULT_API_BASE_URL` to `https://pawfeeder-ten.vercel.app`.

## Verification & Known Scope
- Verified locally: `npm test` PASS, `npm run lint` PASS (51 `.js` files), `npm run build` PASS (Next.js 16.4.6 Turbopack), `arduino-cli compile --fqbn esp32:esp32:esp32 firmware/pawfeeder` PASS.
- Firmware usage: Flash `1,287,199 / 1,310,720 bytes (98%)` (~23.5 KB headroom); RAM `54,836 / 327,680 bytes (16%)`.
- Pending hardware/E2E gates: `PF-B1` (3–5× repeatability at 80°), `PF-B2` (physical offline cold-boot/FIFO bench), `PF-B3` (`empty_burst20` ultrasonic check), `PF-B4` (single-supply USB-C test), `PF-B5` (live E2E on `pawfeeder-ten.vercel.app`).
