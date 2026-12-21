# Release Notes — EmbeVasive (PawFeeder) v1.6.0

This release resolves all 14 Group A findings from Audit v1.5.0 (`PF-H1`–`PF-H2`, `PF-M2`–`PF-M3`, `PF-L1`–`PF-L10`) across firmware, backend, database migrations, frontend mock adapter, and CI/hygiene.

## Added
- **Zero-dependency syntax lint (`scripts/check-syntax.mjs`)**: `npm run lint` sweeps pure-JS directories (`backend`, `shared`, `frontend/data`, `frontend/utils`, `app/api`) with `node --check`, wired into `.github/workflows/ci.yml` between `npm test` and `npm run build`.
- **Expanded domain/i18n smoke tests**: `scripts/check-severity.mjs` now also verifies `shared/domain/next-feed.js` (`nextFeeding`) and `frontend/utils/i18n.js` (`sevLabel`, `localizeNotif` in ID/EN).
- **Centralized Supabase network-error mapping**: exported `isNetworkError()` and `checkNetworkError()` in `backend/http.js`.

## Fixed
- **PF-H1 & PF-H2 (Firmware leftover & pending queue)**: replaced scalar `pendingFeedId`/`pendingFeedAt` with an 8-slot `PendingFeed pending[MAX_SCHEDS]` buffer (`{id, at, nextTry, before, dispensed}`); sends relative clamped `leftover_g = constrain(max(0, w - before), 0, dispensed)`, skips enqueueing when `before` is `NAN`, retries transient `isnan(w)` / `code <= 0` with a 60 s backoff, and clears on any HTTP response (`code > 0`).
- **PF-M2 (Schedule tracking by ID)**: replaced position-indexed `dispensedToday[8]` with `int32_t dispensedIds[MAX_SCHEDS]` keyed by `scheds[i].id` (reset daily) and logged a warning if backend schedules exceed `MAX_SCHEDS`.
- **PF-M3 (HX711 negative drift)**: `bowlWeight()` returns `NAN` when not ready and clamps valid readings with `max(0.0f, v)`; `buildReadingBody()` guards with `!isnan(w)` and dispense logs when falling back to `20.0f`.
- **PF-L1 (Portal pairing WDT)**: added `esp_task_wdt_reset()` inside `connectSta()` loop and at `claimToBackend()` entry.
- **PF-L2 (TLS/HTTPClient reuse)**: promoted `WiFiClientSecure` and `HTTPClient` to globals initialized once in `setup()` (`http.setReuse(true)`), drained response bodies unconditionally when `code > 0` to prevent keep-alive stream desync, and called `secure.stop()` on `saveConfig()`, `clearPairingConfig()`, and WiFi disconnect.
- **PF-L3 (Backend 503 mapping)**: refactored `backend/data.js`, `backend/supabase.js`, and 8 route error sites across 7 route files onto `checkNetworkError()` while preserving 409/404 branches and `pet-photo.js` orphan cleanup.
- **PF-L4 & PF-L5 (Legacy SQL migrations)**: made `database/migrate-multi-device.sql` idempotent on re-run (`if not exists`, `on conflict do nothing`, `drop column if exists`, plus `information_schema.columns` guard around `device_id` backfill/dedupe); added `set search_path = public` to `pair_rate_allow` in `database/migrate-rate-limit.sql`.
- **PF-L6 (Mock adapter i18n)**: localized all 9 error/reject messages in `frontend/data/api-mock.js` using `readStoredLang()`.
- **PF-L7, PF-L8, PF-L9, PF-L10 (Hygiene & CI)**: cleaned firmware header scope comment, ignored `.ua/` and `.y1-backup/` in `.gitignore`, added `"type": "module"` to `package.json` (eliminating `MODULE_TYPELESS_PACKAGE_JSON`), and committed `README.md` Node 20.9+ requirement.

## Verification & Known Scope
- Verified locally: `npm test` PASS, `npm run lint` PASS (51 `.js` files), `npm run build` PASS (Next.js 16.4.6 Turbopack), `arduino-cli compile --fqbn esp32:esp32:esp32 firmware/pawfeeder` PASS.
- Flash usage: `1,284,999 / 1,310,720 bytes (98%)` (~25.7 KB headroom); RAM: `54,644 / 327,680 bytes (16%)`.
- Not runtime-verified in this build: physical ESP32 flashing, live Supabase SQL execution, or deployed browser E2E.