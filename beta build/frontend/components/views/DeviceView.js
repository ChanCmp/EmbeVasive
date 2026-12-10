'use client';
import { useState } from 'react';
import Icon from '@/frontend/components/Icon';
import Modal from '@/frontend/components/Modal';
import { useApp } from '@/frontend/components/AppShell';
import { useAction, useData } from '@/frontend/components/hooks';
import { Loading, LoadError } from '@/frontend/components/ui';
import { PairingFlow } from '@/frontend/components/views/ConnectDeviceView';
import { getDevice, markRefilled, regenerateApiKey, updateDeviceName, unpairDevice } from '@/frontend/data/api';
import { fmtDate, fmtNum, timeAgo } from '@/frontend/utils/format';

export default function DeviceView() {
  const { toast, live, refresh, deviceId, devices, lang = 'id' } = useApp();
  const en = lang === 'en';
  const title = en ? 'Devices' : 'Daftar perangkat';
  const [busy, run] = useAction();
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState(null); // 'rename' | 'regen' | 'unpair' | 'claim'
  const [unpairCode, setUnpairCode] = useState(null);
  const [newKey, setNewKey] = useState(null);
  const state = useData(() => getDevice(deviceId), [deviceId]);

  if (state.error && !state.data) return <LoadError title={title} message={state.error} />;
  if (!state.data) return <Loading title={title} />;
  const dev = state.data;
  const bowl = live ? live.bowl : dev.bowl_weight_g;
  const seen = live ? live.at : dev.last_seen_at;

  const statusText = dev.online ? (en ? 'Connected' : 'Terhubung') : (en ? 'Disconnected' : 'Terputus');
  const statusClass = dev.online ? 'online' : 'offline';

  return (
    <>
      <header className="topbar topbar-display">
        <h1>{title}</h1>
        <div className="spacer" />
        <button className="btn btn-primary btn-square-framed" type="button" onClick={() => setModal('claim')}>
          <span className="btn-sq-ic"><Icon name="plus" /></span>
          {en ? 'Connect new device' : 'Hubungkan perangkat baru'}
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
            <span className="num">{fmtNum(dev.hopper_pct, 0, lang)}% · {fmtNum(bowl, 1, lang)} g</span>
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
                <h3>{en ? 'Device info' : 'Informasi perangkat'}</h3>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setModal('rename')}>
                  <Icon name="edit" />{en ? 'Rename' : 'Ubah nama'}
                </button>
              </div>
              <div className="device-info-strip">
                <div className="device-info-cell"><span className="device-info-k">{en ? 'Name' : 'Nama'}</span><span className="device-info-v">{dev.name}</span></div>
                <div className="device-info-cell"><span className="device-info-k">Device ID</span><span className="device-info-v num">#{dev.id}</span></div>
                <div className="device-info-cell"><span className="device-info-k">{en ? 'Paired on' : 'Dipasangkan'}</span><span className="device-info-v">{fmtDate(dev.paired_at, lang)}</span></div>
                <div className="device-info-cell"><span className="device-info-k">{en ? 'Last active' : 'Terakhir aktif'}</span><span className="device-info-v">{timeAgo(seen, lang)}</span></div>
              </div>
            </div>

            <div className="device-sec hopper-summary">
              <div className="device-sec-head">
                <h3>{en ? 'Hopper stock' : 'Stok hopper'}</h3>
                <button className="btn btn-primary btn-sm" type="button" disabled={busy}
                  onClick={() => run(() => markRefilled(deviceId), en ? 'Stock marked as full' : 'Stok ditandai penuh')}>
                  <Icon name="refresh" />{en ? 'Mark refilled' : 'Sudah diisi ulang'}
                </button>
              </div>
              <div className="hopper-pair">
                <div className="hopper-item">
                  <span className="hopper-lbl">{en ? 'Hopper level' : 'Stok wadah'}</span>
                  <span className="hopper-num num">{fmtNum(dev.hopper_pct, 0, lang)}<small>%</small></span>
                  <span className="muted small">{en ? `~${fmtNum(dev.days_left, 1, lang)} days left` : `±${fmtNum(dev.days_left, 1, lang)} hari lagi`}</span>
                </div>
                <div className="hopper-item">
                  <span className="hopper-lbl">{en ? 'Bowl level' : 'Isi mangkuk'}</span>
                  <span className="hopper-num num">{fmtNum(bowl, 1, lang)}<small>g</small></span>
                  <span className="muted small">{en ? 'Current' : 'Saat ini'}</span>
                </div>
              </div>
              <div className={`meter ${dev.hopper_low ? 'low' : ''}`}>
                <span style={{ width: `${Math.min(100, dev.hopper_pct)}%` }} />
              </div>
              {dev.hopper_low && (
                <div className="hopper-warn-line">
                  <Icon name="alert" />
                  <span>{en ? 'Food stock is running low — refill the hopper and press "Mark refilled".' : 'Stok hampir habis — isi ulang lalu tekan “Sudah diisi ulang”.'}</span>
                </div>
              )}
            </div>
            <div className="device-sec device-sec-key">
              <div className="device-sec-head">
                <h3>{en ? 'Device API key' : 'API key perangkat'}</h3>
                <button className="btn btn-sm" type="button" onClick={() => setModal('regen')}>
                  <Icon name="key" />{en ? 'Generate new key' : 'Buat key baru'}
                </button>
              </div>
              {newKey ? (
                <>
                  <div className="keybox">{newKey}</div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
                    <button className="btn btn-sm" type="button" onClick={async () => {
                      try { await navigator.clipboard.writeText(newKey); toast(en ? 'API key copied' : 'API key disalin'); }
                      catch { toast(en ? 'Copy failed, please copy manually' : 'Gagal menyalin, salin manual', 'alert'); }
                    }}><Icon name="copy" />{en ? 'Copy' : 'Salin'}</button>
                    <span className="tiny">{en ? 'Save now — this key will not be shown again.' : 'Simpan sekarang — key tidak ditampilkan lagi.'}</span>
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
                  <Icon name="alert" />{en ? 'Unpair device' : 'Lepaskan pairing'}
                </button>
              </div>
            </div>
          </div>
        )}
      </article>

      {modal === 'claim' && (
        <Modal onClose={() => setModal(null)}>
          <h3>{en ? 'Connect new device' : 'Hubungkan perangkat baru'}</h3>
          <PairingFlow existingCount={devices.length} onCancel={() => setModal(null)} onConnected={() => { setModal(null); refresh(); }} />
        </Modal>
      )}
      {modal === 'rename' && (
        <RenameModal current={dev.name} busy={busy} lang={lang} onClose={() => setModal(null)} onSave={async (name) => {
          if (await run(() => updateDeviceName(deviceId, name), en ? 'Device name updated' : 'Nama perangkat diperbarui')) setModal(null);
        }} />
      )}
      {modal === 'regen' && (
        <Modal onClose={() => setModal(null)}>
          <div className="confirm-dialog">
            <h3>{en ? 'Generate a new API key?' : 'Buat API key baru?'}</h3>
            <p className="confirm-dialog-lead">{en ? 'The old key stops working immediately and the device must be reconfigured.' : 'Key lama langsung tidak berlaku dan perangkat perlu dikonfigurasi ulang.'}</p>
            <ul className="confirm-dialog-list">
              <li>{en ? 'Used by the device to sync readings and meals to the server.' : 'Dipakai perangkat untuk sinkronisasi data ke server.'}</li>
              <li>{en ? 'The new key is shown only once — save it immediately after generating.' : 'Key baru hanya ditampilkan sekali — segera simpan setelah dibuat.'}</li>
            </ul>
            <div className="modal-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setModal(null)}>{en ? 'Cancel' : 'Batal'}</button>
              <button className="btn btn-danger" type="button" disabled={busy} onClick={async () => {
                let key = null;
                const ok = await run(async () => { key = await regenerateApiKey(deviceId); });
                if (ok) { setModal(null); setNewKey(key); }
              }}><Icon name="key" />{busy ? (en ? 'Generating…' : 'Membuat…') : (en ? 'Yes, generate new' : 'Ya, buat baru')}</button>
            </div>
          </div>
        </Modal>
      )}
      {modal === 'unpair' && (
        <Modal onClose={() => { if (busy) return; setModal(null); setUnpairCode(null); }}>
          {unpairCode ? (
            <>
              <h3>{en ? 'Device unpaired' : 'Perangkat dilepas'}</h3>
              <p className="muted small">{en ? 'The old pairing credentials are no longer valid. New credentials generated:' : 'Kode pairing lama tidak berlaku lagi. Kredensial baru:'}</p>
              <div className="tiny muted" style={{ marginTop: 10 }}><b>{en ? 'New pairing code' : 'Kode pairing baru'}</b></div>
              <div className="keybox" style={{ marginTop: 6 }}>{unpairCode.code}</div>
              <div className="tiny muted" style={{ marginTop: 12 }}><b>{en ? 'New API key' : 'API key baru'}</b> ({en ? 'old key revoked' : 'lama tidak berlaku'})</div>
              <div className="keybox" style={{ marginTop: 6 }}>{unpairCode.apiKey}</div>
              <div className="modal-actions">
                <button className="btn btn-sm" type="button" onClick={async () => {
                  try { await navigator.clipboard.writeText(unpairCode.apiKey); toast(en ? 'New API key copied' : 'API key baru disalin'); }
                  catch { toast(en ? 'Copy failed, please copy manually' : 'Gagal menyalin, salin manual', 'alert'); }
                }}><Icon name="copy" />{en ? 'Copy key' : 'Salin key'}</button>
                <button className="btn btn-primary" type="button" onClick={() => { setModal(null); setUnpairCode(null); refresh(); }}>{en ? 'Done' : 'Selesai'}</button>
              </div>
            </>
          ) : (
            <div className="confirm-dialog">
              <h3>{en ? 'Unpair this device?' : 'Lepaskan pairing?'}</h3>
              <p className="confirm-dialog-lead">{en ? 'This device will be disconnected from your account and return to pairing mode.' : 'Perangkat akan diputus dari akun ini dan kembali ke mode pairing.'}</p>
              <ul className="confirm-dialog-list">
                <li>{en ? 'Feeding history, pet profile, and schedules will be permanently removed.' : 'Riwayat makan, profil pet, dan jadwal dihapus permanen.'}</li>
                <li>{en ? 'Bowl and hopper readings will be reset.' : 'Data bowl & hopper direset ke kosong.'}</li>
                <li>{en ? 'The old API key and pairing code will be revoked (requires setup again).' : 'API key & kode pairing lama hangus (perlu setup ulang).'}</li>
              </ul>
              <div className="modal-actions">
                <button className="btn btn-ghost" type="button" onClick={() => setModal(null)}>{en ? 'Cancel' : 'Batal'}</button>
                <button className="btn btn-danger" type="button" disabled={busy} onClick={async () => {
                  let code = null;
                  const ok = await run(async () => { code = await unpairDevice(deviceId); });
                  if (ok) setUnpairCode({ code: code.pairing_code, apiKey: code.api_key });
                }}><Icon name="alert" />{busy ? (en ? 'Unpairing…' : 'Memproses…') : (en ? 'Yes, unpair' : 'Ya, lepaskan')}</button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function RenameModal({ current, busy, lang = 'id', onClose, onSave }) {
  const en = lang === 'en';
  const [name, setName] = useState(current);
  const onSubmit = (e) => {
    e.preventDefault();
    const v = name.trim();
    if (v) onSave(v);
  };
  return (
    <Modal onClose={onClose}>
      <h3>{en ? 'Rename device' : 'Ubah nama perangkat'}</h3>
      <form className="form" style={{ marginTop: 14 }} onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="dName">{en ? 'Name' : 'Nama'}</label>
          <input className="input" id="dName" maxLength={40} required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{en ? 'Cancel' : 'Batal'}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? (en ? 'Saving…' : 'Menyimpan…') : (en ? 'Save' : 'Simpan')}</button>
        </div>
      </form>
    </Modal>
  );
}
