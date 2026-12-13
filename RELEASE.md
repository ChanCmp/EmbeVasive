# Release Notes — EmbeVasive (PawFeeder)

This release: audit-driven hardening — core feeding cycle implemented, contract fixes across firmware/backend/DB/frontend. No new features.

## Added
- **Core feeding cycle** in `pawfeeder.ino`: schedule cache + servo dropper + feeding POST + leftover PATCH (30 min) + bowl/hopper telemetry in heartbeat.
- **Watchdog**: TWDT 30 s on `loopTask`; WiFi reconnect is non-blocking.
- **Migrations**: `migrate-reclassify-target.sql`; ordered migration list in README.
- **CI**: runs `npm test`; severity tests cover edge cases (dispensed 0, baseline <3, derive smoke).

## Fixed
- **C1**: release zip tracked in git → untracked + `.gitignore`.
- **C2**: firmware header still claimed "NOT implemented" — core cycle now real.
- **H1**: RLS enabled on `pair_rate_limits`.
- **H2**: `AddPetModal` derives free devices synchronously (no N+1 `getPet`, no catch-fallback overwriting existing pets).
- **H3/H4/H5**: non-blocking reconnect + portal `WiFi.disconnect()` on failure; 401 counter reset on config save/clear; HX711 `fastProcessor`.
- **H6/M13/M26**: `reclassify_feedings(bigint, int, bigint)` rewrites only the target row, persists `baseline_pct`/`drop_pct`, locks pets `FOR UPDATE`.
- **M14**: unpair no longer returns `api_key`/`pairing_code`; pet photo deleted via Storage API (direct `storage.objects` DELETE is blocked by Supabase trigger); device auth rejects unowned devices.
- **M16**: auth outages map to 503 instead of forced-logout 401; write queries wrapped in `q()`.
- **Clock safety**: no dispense before RTC/NTP sync; slots fire only in their exact minute (no double-dispense after reboot).
- **Firmware hygiene**: line-based serial parser (typing words no longer factory-resets); tare guarded by `is_ready()`; scan heap freed.
- **Frontend/docs**: load errors surfaced; i18n on error paths; AP passphrase `pawfeeder-setup` documented.
- **Release bundle**: rebuilt without `secrets.h`; independent pre-push audit clean.

## Known (not runtime bugs)
- HX711 on 3V3 rail + floating G13 (M10) is hardware — verify module regulator physically.
- Flash 97% used (~39 KB headroom); public photo bucket.