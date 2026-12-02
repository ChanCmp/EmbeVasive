// POST /api/device/pair  body: { pairing_token, hardware_id, device_name? }
//   Reverse-Claim deeplink: ESP32 memanggil endpoint ini setelah portal berhasil
//   mengunci WiFi. Tidak ada JWT user / X-Device-Key; autentikasi memakai
//   pairing_token 6 digit sekali pakai (atomik via used_at IS NULL).
//   Backend membuat (atau mengikat) baris devices sesuai hardware_id (MAC),
//   emit api_key baru (hanya hash disimpan) dan kembalikan { api_key } ke ESP32.
import { createHash, randomBytes } from 'node:crypto';
import { getServiceClient } from '@/backend/supabase';
import { fail, handle, json, readJson, requireHardwareId, requirePairToken, requireText } from '@/backend/http';

export const POST = handle(async (req) => {
  const body = await readJson(req);
  const token = requirePairToken(body.pairing_token);
  const hardwareId = requireHardwareId(body.hardware_id);
  const now = new Date().toISOString();

  const db = getServiceClient();

  // 2. Cari token valid
  const { data: tok, error: tokErr } = await db.from('pairing_tokens')
    .select('token, user_id, expires_at, used_at')
    .eq('token', token).maybeSingle();
  if (tokErr) throw tokErr;
  if (!tok || tok.used_at !== null || new Date(tok.expires_at).getTime() <= Date.now()) {
    fail('Kode pairing tidak valid atau sudah kadaluarsa.', 404);
  }

  // 4. Cek perangkat sudah ada
  const { data: existing, error: devErr } = await db.from('devices')
    .select('id, name, user_id').eq('hardware_id', hardwareId).maybeSingle();
  if (devErr) throw devErr;

  // 5. Perangkat masih milik orang lain → tolak (harus di-unpair dulu)
  if (existing && existing.user_id !== null && existing.user_id !== tok.user_id) {
    fail('Perangkat masih terhubung ke akun lain. Lepaskan pairing terlebih dahulu.', 409);
  }

  // 6. Kunci token atomik (race condition: hanya sekali sukses)
  const { data: locked, error: lockErr } = await db.from('pairing_tokens')
    .update({ used_at: now })
    .eq('token', token).is('used_at', null)
    .gt('expires_at', now)
    .select('token').maybeSingle();
  if (lockErr) throw lockErr;
  if (!locked) fail('Kode pairing sudah digunakan.', 404);

  // 7. Kredensial baru
  const newApiKey = 'pf_live_' + randomBytes(20).toString('hex');
  const newHash = createHash('sha256').update(newApiKey).digest('hex');
  const newPairingCode = 'FEED-' + randomBytes(4).toString('hex').toUpperCase();

  let finalDevice;
  if (existing) {
    // 8. Update perangkat yang sudah ada
    const update = { user_id: tok.user_id, api_key_hash: newHash, pairing_code: newPairingCode, paired_at: now, last_seen_at: now };
    if (body.device_name !== undefined && body.device_name !== null && String(body.device_name).trim() !== '') {
      update.name = requireText(body.device_name, 'device_name', 40);
    }
    const { data, error: upErr } = await db.from('devices')
      .update(update).eq('id', existing.id).select('id, name').single();
    if (upErr) throw upErr;
    finalDevice = data;
  } else {
    // 9. Insert perangkat baru
    const defaultName = 'PawFeeder ' + hardwareId.slice(-5).replace(':', '');
    const name = body.device_name !== undefined && body.device_name !== null && String(body.device_name).trim() !== ''
      ? requireText(body.device_name, 'device_name', 40)
      : defaultName;
    const { data, error: inErr } = await db.from('devices')
      .insert({
        user_id: tok.user_id,
        name,
        hardware_id: hardwareId,
        api_key_hash: newHash,
        pairing_code: newPairingCode,
        hopper_capacity_g: 1000,
        paired_at: now,
        last_seen_at: now,
      })
      .select('id, name').single();
    if (inErr) throw inErr;
    finalDevice = data;
  }

  // 10. Catat device_id ke token
  const { error: tokUpdateErr } = await db.from('pairing_tokens')
    .update({ device_id: finalDevice.id }).eq('token', token);
  if (tokUpdateErr) throw tokUpdateErr;

  // 11. Balas — key sekali tampil
  return json({ ok: true, device_id: finalDevice.id, device_name: finalDevice.name, api_key: newApiKey }, 200);
});
