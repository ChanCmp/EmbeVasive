// POST /api/device/pair-token  body: {}
//   Buat token pairing 6 digit sementara (10 menit, sekali pakai) milik user
//   terautentikasi. Token dipakai oleh ESP32 saat Reverse-Claim — backend
//   mengembalikan api_key ke ESP32 setelah perangkat berhasil ditembak/pasangkan.
// Auth: Bearer JWT user. Tidak ada body; token dibuat baru (token lama
// milik user yang belum terpakai dibuang dulu).
import { randomInt } from 'node:crypto';
import { getCurrentUser, getServiceClient } from '@/backend/supabase';
import { checkNetworkError, handle, json, PG } from '@/backend/http';
import { q } from '@/backend/data';

export const POST = handle(async (req) => {
  const user = await getCurrentUser(req);
  const db = getServiceClient();

  // Buang token lama milik user yang belum dipakai (mereka kadaluarsa/boros)
  await q(db.from('pairing_tokens')
    .delete().eq('user_id', user.id).is('used_at', null));

  const expiresAt = () => new Date(Date.now() + 10 * 60 * 1000).toISOString();
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = String(randomInt(100000, 1000000)); // 6 digit
    const expires_at = expiresAt();
    const { error } = await db.from('pairing_tokens').insert({
      token,
      user_id: user.id,
      expires_at,
    });
    if (!error) {
      return json({ token, expires_at, ttl_seconds: 600 }, 201);
    }
    if (error.code === PG.UNIQUE) continue; // token kembar — coba lagi
    checkNetworkError(error);
  }
  throw new Error('Gagal membuat token pairing (retry limit).');
});
