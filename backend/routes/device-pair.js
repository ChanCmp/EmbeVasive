// POST /api/device/pair  body: { pairing_token, hardware_id, device_name? }
// Reverse-Claim atomik via RPC pair_device_with_token + rate limiting per IP & hardware_id.
import { createHash, randomBytes } from 'node:crypto';
import { getServiceClient } from '@/backend/supabase';
import { checkNetworkError, fail, handle, json, readJson, requireHardwareId, requirePairToken, requireText } from '@/backend/http';
import { q } from '@/backend/data';

const RATE_WINDOW_MIN = 5;
const RATE_MAX_ATTEMPTS = 10;

// Rate-limit lintas-instance via RPC (bukan Map in-memory yang tidak berbagi di serverless).
async function enforceRateLimit(key) {
  const ok = await q(getServiceClient().rpc('pair_rate_allow', {
    p_key: key,
    p_max: RATE_MAX_ATTEMPTS,
    p_window_min: RATE_WINDOW_MIN,
  }));
  if (!ok) fail('Terlalu banyak percobaan pairing. Coba lagi beberapa menit lagi.', 429);
}

function clientIp(req) {
  const ip = req.headers.get('x-vercel-forwarded-for') || req.headers.get('x-forwarded-for');
  if (ip) {
    const first = ip.split(',')[0].trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'local';
}

export const POST = handle(async (req) => {
  await enforceRateLimit('ip:' + clientIp(req));

  const body = await readJson(req);
  const token = requirePairToken(body.pairing_token);
  const hardwareId = requireHardwareId(body.hardware_id);
  await enforceRateLimit('hw:' + hardwareId);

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
    checkNetworkError(error);
  }

  return json({ ok: true, device_id: data.device_id, device_name: data.device_name, api_key: newApiKey }, 200);
});
