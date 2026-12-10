# Release Notes — EmbeVasive (PawFeeder)

This release: end-to-end pairing, provisioning portal, multi-device/pet, and hardening.

## Added
- **Pairing Reverse-Claim**: 6-digit token + atomic `pair_device_with_token` RPC; per-IP & per-hardware_id rate limiting.
- **Provisioning portal**: AP + captive portal (`http://192.168.4.1`); credentials persisted to flash; auto-exit on success.
- **Multi-device / multi-pet**: 1 user → N devices; per-device pet profile; atomic `unpair_device` RPC (archive + reset + key rotation).
- **Unified firmware** `pawfeeder.ino` (provisioning + sensors + HTTPS CA bundle).

## Fixed
- **A**: portal success page — no auto-refresh; added "you may close this page".
- **B**: pairing poll is `visibilitychange`-aware (detects device when tab becomes visible).
- **M4**: `/api/user` returns `pet_name` (single query) — removes N+1 fetch in HistoryView.
- **C1**: `migrate-device-user-unique.sql` marked OBSOLETE (protects migration order).
- **C2**: `.gitignore` adds `build/`, `.impeccable/`.
- Pairing atomicity, portal htmlEscape, firmware TLS, PairingFlow unification, photo-delete warnings.
- **Dashboard N+1**: `DashboardView` now reads `pet_name` from `/api/user` (no per-device `getPet`).
- **Repo hygiene**: removed duplicate `beta build/` tree and superseded sketches (`provision`, `net-test`, `hardware`).

## Known (not runtime bugs)
- AP pass hardcoded; 95% flash headroom; public photo bucket.