'use client';
import { useEffect, useState } from 'react';
import Icon from '@/frontend/components/Icon';
import Modal from '@/frontend/components/Modal';
import { useApp } from '@/frontend/components/AppShell';
import { useAction, useData } from '@/frontend/components/hooks';
import { Loading, LoadError } from '@/frontend/components/ui';
import { createPairToken, getDevice, getSession, LOW_STOCK_PCT, markRefilled, regenerateApiKey, updateDeviceName, unpairDevice } from '@/frontend/data/api';
import { fmtDate, fmtNum, fmtTime, timeAgo } from '@/frontend/utils/format';

const TITLE = 'Daftar perangkat';

export default function DeviceView() {
  const { toast, live, refresh, deviceId, devices } = useApp();
  const [busy, run] = useAction();
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState(null); // 'rename' | 'regen' | 'unpair' | 'claim'
  const [unpairCode, setUnpairCode] = useState(null);
  const [newKey, setNewKey] = useState(null);
  const state = useData(() => getDevice(deviceId), [deviceId]);

  if (state.error && !state.data) return <LoadError title={TITLE} message={state.error} />;
  if (!state.data) return <Loading title={TITLE} />;
  const dev = state.data;
  const bowl = live ? live.bowl : dev.bowl_weight_g;
  const bowlAt = live ? live.at : dev.bowl_read_at;
  const seen = live ? live.at : dev.last_seen_at;

  const statusText = dev.online ? 'Terhubung' : 'Terputus';
  const statusClass = dev.online ? 'online' : 'offline';

  return (
    <>
      <header className="topbar topbar-display">
        <h1>{TITLE}</h1>
        <div className="spacer" />
        <button className="btn btn-primary btn-square-framed" type="button" onClick={() => setModal('claim')}>
          <span className="btn-sq-ic"><Icon name="plus" /></span>
          Hubungkan perangkat baru
        </button>
      </header>

      <article className="device-card">
        <button className="device-row" type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="device-ic-box"><Icon name="cpu" /></span>
          <div>
            <div className="device-name">{dev.name}</div>
            <span className={`device-status ${statusClass}`}><span className="device-dot" />{statusText}</span>
          </div>
          <div className="device-meta-right">
            <span className="num">{fmtNum(dev.hopper_pct)}% · {fmtNum(bowl, 1)} g</span>
            <span className="device-chev-btn">
              <svg className={`ic device-chev ${open ? 'open' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </div>
        </button>

        {open && (
          <div className="device-drawer">
            <div className="device-sec device-info-band">
              <div className="device-sec-head">
                <h3>Informasi perangkat</h3>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setModal('rename')}><Icon name="edit" />Ubah nama</button>
              </div>
              <div className="device-info-strip">
                <div className="device-info-cell"><span className="device-info-k">Nama</span><span className="device-info-v">{dev.name}</span></div>
                <div className="device-info-cell"><span className="device-info-k">Device ID</span><span className="device-info-v num">#{dev.id}</span></div>
                <div className="device-info-cell"><span className="device-info-k">Dipasangkan</span><span className="device-info-v">{fmtDate(dev.paired_at)}</span></div>
                <div className="device-info-cell"><span className="device-info-k">Terakhir aktif</span><span className="device-info-v">{timeAgo(seen)}</span></div>
              </div>
            </div>

            <div className="device-sec hopper-summary">
              <div className="device-sec-head">
                <h3>Stok hopper</h3>
                <button className="btn btn-primary btn-sm" type="button" disabled={busy}
                  onClick={() => run(() => markRefilled(deviceId), 'Stok ditandai penuh')}>
                  <Icon name="refresh" />Sudah diisi ulang
                </button>
              </div>
              <div className="hopper-pair">
                <div className="hopper-item">
                  <span className="hopper-lbl">Stok wadah</span>
                  <span className="hopper-num num">{fmtNum(dev.hopper_pct)}<small>%</small></span>
                  <span className="muted small">±{fmtNum(dev.days_left, 1)} hari lagi</span>
                </div>
                <div className="hopper-item">
                  <span className="hopper-lbl">Isi mangkuk</span>
                  <span className="hopper-num num">{fmtNum(bowl, 1)}<small>g</small></span>
                  <span className="muted small">Saat ini</span>
                </div>
              </div>
              <div className={`meter ${dev.hopper_low ? 'low' : ''}`}>
                <span style={{ width: `${Math.min(100, dev.hopper_pct)}%` }} />
              </div>
              {dev.hopper_low && (
                <div className="hopper-warn-line">
                  <Icon name="alert" />
                  <span>Stok hampir habis — isi ulang lalu tekan “Sudah diisi ulang”.</span>
                </div>
              )}
            </div>
            <div className="device-sec device-sec-key">
              <div className="device-sec-head">
                <h3>API key perangkat</h3>
                <button className="btn btn-sm" type="button" onClick={() => setModal('regen')}><Icon name="key" />Buat key baru</button>
              </div>
              {newKey ? (
                <>
                  <div className="keybox">{newKey}</div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
                    <button className="btn btn-sm" type="button" onClick={async () => {
                      try { await navigator.clipboard.writeText(newKey); toast('API key disalin'); } catch { toast('Gagal menyalin, salin manual', 'alert'); }
                    }}><Icon name="copy" />Salin</button>
                    <span className="tiny">Simpan sekarang — key tidak ditampilkan lagi.</span>
                  </div>
                </>
              ) : (
                <div className="keybox">••••••••••••••••••••••••</div>
              )}
            </div>
            <div className="device-sec device-sec-compact">
              <div className="device-sec-head">
                <h3>Pairing</h3>
                <button className="btn btn-sm btn-danger" type="button" disabled={busy} onClick={() => setModal('unpair')}>
                  <Icon name="alert" />Lepaskan pairing
                </button>
              </div>
            </div>
          </div>
        )}
      </article>

      {modal === 'claim' && (
        <ClaimModal existingCount={devices.length} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />
      )}
      {modal === 'rename' && (
        <RenameModal current={dev.name} busy={busy} onClose={() => setModal(null)} onSave={async (name) => {
          if (await run(() => updateDeviceName(deviceId, name), 'Nama perangkat diperbarui')) setModal(null);
        }} />
      )}
      {modal === 'regen' && (
        <Modal onClose={() => setModal(null)}>
          <div className="confirm-dialog">
            <h3>Buat API key baru?</h3>
            <p className="confirm-dialog-lead">Key lama langsung tidak berlaku dan perangkat perlu dikonfigurasi ulang.</p>
            <ul className="confirm-dialog-list">
              <li>Dipakai perangkat untuk sinkronisasi data ke server.</li>
              <li>Key baru hanya ditampilkan sekali — segera simpan setelah dibuat.</li>
            </ul>
            <div className="modal-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn btn-danger" type="button" disabled={busy} onClick={async () => {
                let key = null;
                const ok = await run(async () => { key = await regenerateApiKey(deviceId); });
                if (ok) { setModal(null); setNewKey(key); }
              }}><Icon name="key" />{busy ? 'Membuat…' : 'Ya, buat baru'}</button>
            </div>
          </div>
        </Modal>
      )}
      {modal === 'unpair' && (
        <Modal onClose={() => { if (busy) return; setModal(null); setUnpairCode(null); }}>
          {unpairCode ? (
            <>
              <h3>Perangkat dilepas</h3>
              <p className="muted small">Kode pairing lama tidak berlaku lagi. AI apa saja yang ter-reset:</p>
              <div className="tiny muted" style={{ marginTop: 10 }}><b>Kode pairing baru</b></div>
              <div className="keybox" style={{ marginTop: 6 }}>{unpairCode.code}</div>
              <div className="tiny muted" style={{ marginTop: 12 }}><b>API key baru</b> (lama tidak berlaku)</div>
              <div className="keybox" style={{ marginTop: 6 }}>{unpairCode.apiKey}</div>
              <div className="modal-actions">
                <button className="btn btn-sm" type="button" onClick={async () => {
                  try { await navigator.clipboard.writeText(unpairCode.apiKey); toast('API key baru disalin'); } catch { toast('Gagal menyalin, salin manual', 'alert'); }
                }}><Icon name="copy" />Salin key</button>
                <button className="btn btn-primary" type="button" onClick={() => { setModal(null); setUnpairCode(null); refresh(); }}>Selesai</button>
              </div>
            </>
          ) : (
            <>
              <div className="confirm-dialog">
                <h3>Lepaskan pairing?</h3>
                <p className="confirm-dialog-lead">Perangkat akan diputus dari akun ini dan kembali ke mode pairing.</p>
                <ul className="confirm-dialog-list">
                  <li>Riwayat makan, profil pet, dan jadwal dihapus permanen.</li>
                  <li>Data bowl &amp; hopper direset ke kosong.</li>
                  <li>API key &amp; kode pairing lama hangus (perlu setup ulang).</li>
                </ul>
                <div className="modal-actions">
                  <button className="btn btn-ghost" type="button" onClick={() => setModal(null)}>Cancel</button>
                  <button className="btn btn-danger" type="button" disabled={busy} onClick={async () => {
                    let code = null;
                    const ok = await run(async () => { code = await unpairDevice(deviceId); });
                    if (ok) setUnpairCode({ code: code.pairing_code, apiKey: code.api_key });
                  }}><Icon name="alert" />{busy ? 'Memproses…' : 'Ya, lepaskan'}</button>
                </div>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

function ClaimModal({ existingCount, onClose, onDone }) {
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
      setPairInfo(await createPairToken());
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
        if (session && session.devices && session.devices.length > existingCount) {
          setDone(true);
          toast('Perangkat berhasil terhubung');
          onDone();
        }
      } catch { /* coba lagi siklus berikutnya */ }
    }, 3000);
    return () => clearInterval(t);
  }, [done, existingCount, onDone, toast]);

  const fmtCountdown = (sec) => {
    const s = Math.max(0, sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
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
    <Modal onClose={onClose}>
      <h3>Hubungkan perangkat baru</h3>
      {error && <div className="tiny" role="status" style={{ color: 'var(--st-urgent-ink)' }}>{error}</div>}
      {pairInfo && !error && <div className="pair-code-box">{token}</div>}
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
      <div className="modal-actions" style={{ marginTop: 14 }}>
        <button className="btn btn-ghost" type="button" onClick={onClose}>Batal</button>
        <button className="btn btn-sm" type="button" onClick={copyToken} disabled={!pairInfo}>Salin kode</button>
        <button className="btn btn-primary" type="button" onClick={fetchToken} disabled={busy}>
          {busy ? 'Membuat…' : 'Buat kode baru'}
        </button>
      </div>
    </Modal>
  );
}

function RenameModal({ current, busy, onClose, onSave }) {
  const [name, setName] = useState(current);
  const onSubmit = (e) => {
    e.preventDefault();
    const v = name.trim();
    if (v) onSave(v);
  };
  return (
    <Modal onClose={onClose}>
      <h3>Ubah nama perangkat</h3>
      <form className="form" style={{ marginTop: 14 }} onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="dName">Nama</label>
          <input className="input" id="dName" maxLength={40} required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Batal</button>
          <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
        </div>
      </form>
    </Modal>
  );
}
