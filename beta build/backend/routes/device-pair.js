// POST /api/device/pair  body: { pairing_token, hardware_id, device_name? }
// Reverse-Claim atomik via RPC pair_device_with_token + rate limiting per IP & hardware_id.
import { createHash, randomBytes } from 'node:crypto';
import { getServiceClient } from '@/backend/supabase';
import { fail, handle, json, readJson, requireHardwareId, requirePairToken, requireText } from '@/backend/http';

const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 10;
const buckets = new Map();

function enforceRateLimit(key) {
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (list.length >= RATE_MAX_ATTEMPTS) {
    fail('Terlalu banyak percobaan pairing. Coba lagi beberapa menit lagi.', 429);
  }
  list.push(now);
  buckets.set(key, list);
  if (buckets.size > 500) {
    for (const [k, v] of buckets) {
      if (!v.some((ts) => now - ts < RATE_WINDOW_MS)) buckets.delete(k);
    }
  }
}

function clientIp(req) {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'local';
}

export const POST = handle(async (req) => {
  enforceRateLimit('ip:' + clientIp(req));

  const body = await readJson(req);
  const token = requirePairToken(body.pairing_token);
  const hardwareId = requireHardwareId(body.hardware_id);
  enforceRateLimit('hw:' + hardwareId);

  const deviceName = body.device_name !== undefined && body.device_name !== null && String(body.device_name).trim() !== ''
    ? requireText(body.device_name, 'device_name', 40)
    : null;

  const newApiKey = 'pf_live_' + randomBytes(20).toString('hex');
  const newHash = createHash('sha256').update(newApiKey).digest('hex');
  const newPairingCode = 'FEED-' + randomBytes(4).toString('hex').toUpperCase();

  const { data, error } = await getServiceClient().rpc('pair_device_with_token', {
    p_token: token,
    p_hardware_id: hardwareId,
    p_api_key_hash: newHash,
    p_pairing_code: newPairingCode,
    p_device_name: deviceName,
  });

  if (error) {
    const msg = error.message || '';
    if (msg.includes('token_invalid')) fail('Kode pairing tidak valid atau sudah kadaluarsa.', 404);
    if (msg.includes('device_owned_by_other')) fail('Perangkat masih terhubung ke akun lain. Lepaskan pairing terlebih dahulu.', 409);
    throw error;
  }

  return json({ ok: true, device_id: data.device_id, device_name: data.device_name, api_key: newApiKey }, 200);
});
