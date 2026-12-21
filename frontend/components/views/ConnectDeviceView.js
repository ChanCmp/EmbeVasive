'use client';
/* Komponen pairing Reverse-Claim bersama (dipakai ConnectDeviceView & modal tambah perangkat di DeviceView). */
import { useEffect, useState } from 'react';
import { useApp } from '@/frontend/components/AppShell';
import { Topbar } from '@/frontend/components/ui';
import { createPairToken, getSession } from '@/frontend/data/api';

const fmtCountdown = (sec) => {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function PairingFlow({ existingCount = 0, onConnected, onCancel }) {
  const { toast, lang = 'id' } = useApp();
  const en = lang === 'en';
  const [pairInfo, setPairInfo] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const fetchToken = async (isAlive = () => true) => {
    setBusy(true);
    setError(null);
    try {
      const info = await createPairToken();
      if (isAlive()) setPairInfo(info);
    } catch (err) {
      if (isAlive()) setError(err.message || (en ? 'Failed to generate pairing code.' : 'Gagal membuat kode pairing.'));
    } finally {
      if (isAlive()) setBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    fetchToken(() => alive);
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!pairInfo) return;
    const tick = () => setSecondsLeft(Math.ceil((new Date(pairInfo.expires_at) - Date.now()) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [pairInfo]);

  useEffect(() => {
    if (done) return;
    let alive = true;
    let busy = false;
    const check = async () => {
      if (busy || !alive) return;
      busy = true;
      try {
        const session = await getSession();
        if (alive && session && session.devices && session.devices.length > existingCount) {
          alive = false;
          setDone(true);
          toast(en ? 'Device connected successfully' : 'Perangkat berhasil terhubung');
          onConnected();
        }
      } catch { /* coba lagi siklus berikutnya */ }
      finally { busy = false; }
    };
    const t = setInterval(check, 3000);
    // tab background di-throttle browser; cek ulang saat tab kembali visible
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [done, existingCount, onConnected, toast, en]);

  const token = pairInfo && pairInfo.token ? pairInfo.token.replace(/(\d{3})(\d{3})/, '$1 $2') : '';
  const expired = pairInfo && secondsLeft <= 0;

  const copyToken = async () => {
    if (!pairInfo) return;
    try {
      await navigator.clipboard.writeText(pairInfo.token);
      toast(en ? 'Code copied' : 'Kode disalin');
    } catch {
      toast(en ? 'Copy failed, please copy manually' : 'Gagal menyalin, salin manual', 'alert');
    }
  };

  return (
    <>
      {error && <div className="tiny" role="status" style={{ color: 'var(--st-urgent-ink)' }}>{error}</div>}
      {pairInfo && !error && <div className="pair-code-box">{token}</div>}
      {pairInfo && (
        <div className="pair-wait">
          {expired ? (en ? 'Code expired' : 'Kode kedaluwarsa') : (en ? 'Waiting for device to connect…' : 'Menunggu perangkat terhubung…')}
          {!expired && <span className="num">{en ? `Expires in ${fmtCountdown(secondsLeft)}` : `Kode kedaluwarsa dalam ${fmtCountdown(secondsLeft)}`}</span>}
        </div>
      )}
      <ol className="pair-steps">
        <li>{en ? 'Power on your PawFeeder (or hold the BOOT button for 5s until the LED blinks rapidly)' : 'Nyalakan PawFeeder baru (atau tahan tombol BOOT 5 detik sampai LED kedip cepat)'}</li>
        <li>{en ? "Connect to WiFi 'PawFeeder-XXXX' (password: pawfeeder-setup), then open http://192.168.4.1/" : "Sambungkan WiFi ke 'PawFeeder-XXXX' (password: pawfeeder-setup), lalu buka http://192.168.4.1/"}</li>
        <li>{en ? "Select your 2.4 GHz WiFi, enter password + 6-digit code + server URL, then click 'Connect'" : "Pilih WiFi rumah (2.4 GHz), masukkan password + kode 6 digit dari dashboard, klik 'Hubungkan'"}</li>
      </ol>
      <div className="modal-actions" style={{ marginTop: 14 }}>
        {onCancel && <button className="btn btn-ghost" type="button" onClick={onCancel}>{en ? 'Cancel' : 'Batal'}</button>}
        <button className="btn btn-sm" type="button" onClick={copyToken} disabled={!pairInfo}>{en ? 'Copy code' : 'Salin kode'}</button>
        <button className="btn btn-primary" type="button" onClick={() => fetchToken()} disabled={busy}>
          {busy ? (en ? 'Generating…' : 'Membuat…') : (en ? 'Generate new code' : 'Buat kode baru')}
        </button>
      </div>
    </>
  );
}

export default function ConnectDeviceView({ onConnected }) {
  const { lang = 'id' } = useApp();
  const en = lang === 'en';
  return (
    <>
      <Topbar
        title={en ? 'Connect device' : 'Hubungkan perangkat'}
        sub={en ? 'This account is not linked to a feeder yet' : 'Akun ini belum terhubung ke feeder'}
      />
      <div className="card" style={{ maxWidth: 460 }}>
        <PairingFlow existingCount={0} onConnected={onConnected} />
      </div>
    </>
  );
}
