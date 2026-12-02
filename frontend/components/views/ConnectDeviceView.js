'use client';
/* Tampil bila user sudah login tapi belum punya perangkat: tampilkan kode pairing
   berumur pendek beserta panduan langkah, lalu auto-deteksi perangkat baru terhubung. */
import { useEffect, useState } from 'react';
import { useApp } from '@/frontend/components/AppShell';
import { Topbar } from '@/frontend/components/ui';
import { createPairToken, getSession } from '@/frontend/data/api';

const fmtCountdown = (sec) => {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function ConnectDeviceView({ onConnected }) {
  const { toast } = useApp();
  const [pairInfo, setPairInfo] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const fetchToken = async () => {
    setBusy(true);
    setError(null);
    try {
      const info = await createPairToken();
      setPairInfo(info);
    } catch (err) {
      setError(err.message || 'Gagal membuat kode pairing.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { fetchToken(); }, []);

  useEffect(() => {
    if (!pairInfo) return;
    const tick = () => setSecondsLeft(Math.ceil((new Date(pairInfo.expires_at) - Date.now()) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [pairInfo]);

  useEffect(() => {
    if (done) return;
    const t = setInterval(async () => {
      try {
        const session = await getSession();
        if (session && session.devices && session.devices.length > 0) {
          setDone(true);
          toast('Perangkat berhasil terhubung');
          onConnected();
        }
      } catch { /* sesi bisa lewat; coba lagi siklus berikutnya */ }
    }, 3000);
    return () => clearInterval(t);
  }, [done, onConnected, toast]);

  const token = pairInfo && pairInfo.token ? pairInfo.token.replace(/(\d{3})(\d{3})/, '$1 $2') : '';
  const expired = pairInfo && secondsLeft <= 0;

  const copyToken = async () => {
    if (!pairInfo) return;
    try {
      await navigator.clipboard.writeText(pairInfo.token);
      toast('Kode disalin');
    } catch {
      toast('Gagal menyalin, salin manual', 'alert');
    }
  };

  return (
    <>
      <Topbar title="Hubungkan perangkat" sub="Akun ini belum terhubung ke feeder" />
      <div className="card" style={{ maxWidth: 460 }}>
        {error && <div className="tiny" role="status" style={{ color: 'var(--st-urgent-ink)' }}>{error}</div>}
        {pairInfo && !error && (
          <div className="pair-code-box">{token}</div>
        )}
        {pairInfo && (
          <div className="pair-wait">
            {expired ? 'Kode kedaluwarsa' : 'Menunggu perangkat terhubung…'}
            {!expired && <span className="num">Kode kadaluarsa dalam {fmtCountdown(secondsLeft)}</span>}
          </div>
        )}
        <ol className="pair-steps">
          <li>Nyalakan PawFeeder baru (atau tahan tombol BOOT 5 detik sampai LED kedip cepat)</li>
          <li>Sambungkan WiFi ke 'PawFeeder-XXXX', lalu buka http://192.168.4.1/</li>
          <li>Pilih WiFi rumah (2.4 GHz), masukkan password + kode 6 digit dari dashboard, klik 'Hubungkan'</li>
        </ol>
        <div className="modal-actions" style={{ marginTop: 16 }}>
          <button className="btn btn-sm" type="button" onClick={copyToken} disabled={!pairInfo}>Salin kode</button>
          <button className="btn btn-primary" type="button" onClick={fetchToken} disabled={busy}>
            {busy ? 'Membuat…' : 'Buat kode baru'}
          </button>
        </div>
      </div>
    </>
  );
}
