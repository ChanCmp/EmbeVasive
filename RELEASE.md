# Release Notes — EmbeVasive (PawFeeder)

Versi ini: pairing end-to-end + provisioning portal + multi-device/pet + hardening.

## Added
- **Pairing Reverse-Claim**: token 6-digit + RPC `pair_device_with_token` atomik; rate-limit per IP & hardware_id.
- **Provisioning portal**: AP + captive portal (`http://192.168.4.1`), kredensial tersimpan di flash, auto-exit setelah sukses.
- **Multi-device / multi-pet**: 1 user → N device; profil pet per device; `unpair_device` RPC atomik (arsip + reset + rotasi key).
- **Firmware terpadu** `pawfeeder.ino` (provisioning + sensor + HTTPS CA bundle).

## Fixed
- **A**: halaman sukses portal — tanpa auto-refresh, tambah "boleh tutup halaman ini".
- **B**: poll pairing sadar `visibilitychange` (deteksi device saat tab kembali visible).
- **M4**: `/api/user` kirim `pet_name` (1 query) — hilangkan N+1 fetch di HistoryView.
- **C1**: `migrate-device-user-unique.sql` ditandai OBSOLETE (jaga urutan migrasi).
- **C2**: `.gitignore` + `build/`, `.impeccable/`.
- Pairing atomicity, htmlEscape portal, TLS firmware, unifikasi PairingFlow, warning hapus foto.

## Known (bukan bug runtime)
- Rate-limit in-memory (single-instance); open AP prototype; headroom flash 95%; bucket foto publik.