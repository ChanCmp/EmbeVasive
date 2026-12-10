'use client';
import { useEffect, useMemo, useState } from 'react';
import Icon from '@/frontend/components/Icon';
import Modal from '@/frontend/components/Modal';
import { useApp } from '@/frontend/components/AppShell';
import { useAction, useData } from '@/frontend/components/hooks';
import { Loading, LoadError, PetPhoto } from '@/frontend/components/ui';
import { deletePet, getDevice, getFeedings, getPet, removePetPhoto, updatePet } from '@/frontend/data/api';
import { classifyAll } from '@/shared/domain/severity';
import { fmtDate, fmtTime } from '@/frontend/utils/format';
import { sevLabel } from '@/frontend/utils/i18n';

const FIELDS = ['name', 'watch_pct', 'moderate_pct', 'urgent_pct', 'moderate_session'];

export default function PetView() {
  const { pickPhoto, photoBusy, deviceId, devices, refresh, toast, lang = 'id' } = useApp();
  const en = lang === 'en';
  const title = en ? 'Pet Profile' : 'Profil Pet';
  const [busy, run] = useAction();
  const [edits, setEdits] = useState({}); // hanya field yang diubah user & belum disimpan
  const [err, setErr] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [photoMenu, setPhotoMenu] = useState(false);
  const [addPetOpen, setAddPetOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const state = useData(async () => {
    const [dev, pet, feedings] = await Promise.all([
      getDevice(deviceId),
      getPet(deviceId).catch(() => null),
      getFeedings(deviceId, { days: 21 }).catch(() => []),
    ]);
    return { dev, pet, chrono: (feedings || []).slice().reverse() };
  }, [deviceId]);

  const pet = state.data && state.data.pet;
  // nilai form = data tersimpan + perubahan yang belum disimpan
  const draft = useMemo(() => (pet ? { ...Object.fromEntries(FIELDS.map((k) => [k, pet[k]])), ...edits } : null), [pet, edits]);
  const sim = useMemo(() => {
    if (!state.data || !draft) return [];
    return classifyAll(state.data.chrono, draft).filter((f) => f.status !== 'pending').slice(-21);
  }, [state.data, draft]);
  const counts = useMemo(() => ({
    normal: sim.filter((f) => f.status === 'normal').length,
    watch: sim.filter((f) => f.status === 'watch').length,
    moderate: sim.filter((f) => f.status === 'moderate').length,
    urgent: sim.filter((f) => f.status === 'urgent').length,
  }), [sim]);

  if (state.error && !state.data) return <LoadError title={title} message={state.error} />;
  if (!state.data) return <Loading title={title} />;
  const orderOk = draft ? draft.watch_pct < draft.moderate_pct && draft.moderate_pct < draft.urgent_pct : true;
  const dirty = draft && pet ? FIELDS.some((k) => draft[k] !== pet[k]) : false;
  const hasPet = !!(pet && draft && pet.name && pet.name.trim());
  const dev = state.data.dev;
  const currentDevice = devices.find((d) => d.id === deviceId);
  const deviceName = (dev && dev.name) || (currentDevice ? currentDevice.name : '');
  const connState = dev ? (dev.online ? 'online' : (dev.connecting ? 'connecting' : 'offline')) : 'offline';
  const connColor = connState === 'online' ? 'var(--st-normal)' : connState === 'connecting' ? 'var(--st-watch)' : 'var(--st-urgent)';
  const connLabel = connState === 'online'
    ? (en ? 'Connected' : 'Terhubung')
    : connState === 'connecting'
      ? (en ? 'Connecting' : 'Sedang menghubungkan')
      : (en ? 'Disconnected' : 'Tidak terhubung');
  const set = (k, v) => { setEdits((d) => ({ ...d, [k]: v })); setErr(''); };

  const onSubmit = async (e) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) return setErr(en ? 'Name is required.' : 'Nama wajib diisi.');
    const { watch_pct, moderate_pct, urgent_pct, moderate_session } = draft;
    const ok = await run(
      () => updatePet(deviceId, { name, watch_pct, moderate_pct, urgent_pct, moderate_session }),
      en ? 'Profile & thresholds saved' : 'Profil & threshold disimpan',
    );
    if (ok) setEdits({});
  };

  const detailDrawer = draft && pet ? (
    <div className="pet-drawer">
      <form className="pet-sec pet-thr" onSubmit={onSubmit}>
        <div className="pet-thr-top">
          <h3>{en ? 'Appetite thresholds' : 'Threshold nafsu makan'}</h3>
          <input className="pet-thr-name" aria-label={en ? 'Pet name' : 'Nama pet'} required maxLength={40} value={draft.name} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="pet-thr-grid">
          {[
            ['watch_pct', sevLabel('watch', lang), 'var(--st-watch)'],
            ['moderate_pct', sevLabel('moderate', lang), 'var(--st-moderate)'],
            ['urgent_pct', sevLabel('urgent', lang), 'var(--st-urgent)'],
          ].map(([k, lbl, col]) => (
            <div className="pet-thr-cell" key={k}>
              <span className="pet-thr-k"><i style={{ background: col }} />{lbl}</span>
              <div className="pet-thr-num num">{draft[k]}<small>%</small></div>
              <div className="pet-thr-btns">
                <button type="button" onClick={() => set(k, Math.max(1, draft[k] - 5))}>−</button>
                <button type="button" onClick={() => set(k, Math.min(100, draft[k] + 5))}>+</button>
              </div>
            </div>
          ))}
        </div>
        <div className="pet-thr-bar">
          <span style={{ width: `${draft.watch_pct}%`, background: 'var(--st-normal)' }} />
          <span style={{ width: `${Math.max(0, draft.moderate_pct - draft.watch_pct)}%`, background: 'var(--st-watch)' }} />
          <span style={{ width: `${Math.max(0, draft.urgent_pct - draft.moderate_pct)}%`, background: 'var(--st-moderate)' }} />
          <span style={{ flex: 1, background: 'var(--st-urgent)' }} />
        </div>
        {(err || !orderOk) && (
          <div className="tiny" style={{ color: 'var(--st-urgent-ink)' }}>
            {err || (en ? 'Order must be: Mild < Moderate < Urgent.' : 'Urutan harus: Ringan < Sedang < Parah.')}
          </div>
        )}
        <div className="pet-thr-foot">
          <div className="pet-thr-sess">
            <span>{en ? 'Moderate streak' : 'Beruntun Sedang'}</span>
            <div className="pet-thr-sess-ctl">
              <button type="button" onClick={() => set('moderate_session', Math.max(1, draft.moderate_session - 1))}>−</button>
              <span className="num">{draft.moderate_session}</span>
              <button type="button" onClick={() => set('moderate_session', Math.min(10, draft.moderate_session + 1))}>+</button>
            </div>
          </div>
          {dirty && (
            <div className="pet-thr-actions">
              <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => { setEdits({}); setErr(''); }}>
                {en ? 'Cancel' : 'Batal'}
              </button>
              <button className="btn btn-primary btn-sm" type="submit" disabled={!orderOk || busy}>
                <Icon name="check" />{busy ? (en ? 'Saving…' : 'Menyimpan…') : (en ? 'Save changes' : 'Simpan perubahan')}
              </button>
            </div>
          )}
        </div>
      </form>

      <div className="pet-sec pet-prv">
        <div className="pet-prv-head">
          <h3>{en ? 'Threshold preview' : 'Pratinjau threshold'}</h3>
          <span className="pet-prv-sub num">{en ? `Last ${sim.length} sessions` : `${sim.length} sesi terakhir`}</span>
        </div>
        <div className="pet-prv-dots-wrap">
          <div className="pet-prv-dots">
            {sim.map((f) => (
              <span key={f.id} className={`pet-prv-dot s-${f.status}`}
                title={`${fmtDate(f.scheduled_at, lang)} ${fmtTime(f.scheduled_at)} · ${sevLabel(f.status, lang)}`} />
            ))}
          </div>
          <div className="pet-prv-axis">
            <span>{en ? 'Oldest' : 'Terlama'}</span>
            <span>{en ? 'Latest' : 'Terbaru'}</span>
          </div>
        </div>
        <div className="pet-prv-legend num">
          {[
            ['normal', 'var(--st-normal)'],
            ['watch', 'var(--st-watch)'],
            ['moderate', 'var(--st-moderate)'],
            ['urgent', 'var(--st-urgent)'],
          ].map(([s, col]) => (
            <span className="pet-prv-leg-item" key={s}>
              <i style={{ background: col }} />{sevLabel(s, lang)} <b>{counts[s]}</b>
            </span>
          ))}
        </div>
      </div>

      <button className="pet-del-row" type="button" onClick={() => setConfirmRemove(true)}>
        <Icon name="trash" />{en ? `Delete ${draft.name || pet.name}'s profile` : `Hapus profil ${draft.name || pet.name}`}
      </button>
    </div>
  ) : null;

  return (
    <>
      <header className="topbar topbar-display pet-topbar">
        <h1>{title}</h1>
        <div className="spacer" />
        <button className="btn btn-primary btn-pill-cta" type="button" onClick={() => setAddPetOpen(true)}>
          <Icon name="plus" />
          {en ? 'Add new profile' : 'Tambah profil baru'}
        </button>
      </header>
      {hasPet ? (
        <article className="pet-card">
          <div className="pet-card-head" role="button" tabIndex={0} aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v); } }}>
            <PetPhoto pet={pet} className="pet-thumb" onClick={(e) => { e.stopPropagation(); setPhotoMenu(true); }} />
            <div className="pet-ident">
              <div className="pet-name">{draft.name || pet.name}</div>
              {deviceName && (
                <span className="pet-dev-line" title={connLabel}>
                  <span className="pet-conn-dot" style={{ background: connColor, color: connColor }} aria-label={connLabel} />
                  {deviceName}
                </span>
              )}
            </div>
            <span className="device-chev-btn" aria-hidden="true">
              <svg className={`ic device-chev ${open ? 'open' : ''}`} viewBox="0 0 24 24">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </div>
          {!open && (
            <div className="pet-preview-band" onClick={() => setOpen(true)}>
              <div className="pet-preview-col">
                <span className="pet-preview-k">{en ? 'Appetite thresholds' : 'Threshold nafsu makan'}</span>
                <div className="pet-preview-v num">
                  <span style={{ color: 'var(--st-watch-ink)' }}>{sevLabel('watch', lang)} {draft.watch_pct}%</span>
                  <span style={{ color: 'var(--st-moderate-ink)' }}>{sevLabel('moderate', lang)} {draft.moderate_pct}%</span>
                  <span style={{ color: 'var(--st-urgent-ink)' }}>{sevLabel('urgent', lang)} {draft.urgent_pct}%</span>
                </div>
                <div className="pet-mini-scale">
                  <span style={{ width: `${draft.watch_pct}%`, background: 'var(--st-normal)' }} />
                  <span style={{ width: `${Math.max(0, draft.moderate_pct - draft.watch_pct)}%`, background: 'var(--st-watch)' }} />
                  <span style={{ width: `${Math.max(0, draft.urgent_pct - draft.moderate_pct)}%`, background: 'var(--st-moderate)' }} />
                  <span style={{ flex: 1, background: 'var(--st-urgent)' }} />
                </div>
              </div>
              <div className="pet-preview-col">
                <span className="pet-preview-k">{en ? 'Last 21 sessions preview' : 'Pratinjau 21 sesi terakhir'}</span>
                <div className="pet-preview-v num">
                  <span style={{ color: 'var(--st-normal-ink)' }}>{counts.normal} {sevLabel('normal', lang)}</span>
                  <span style={{ color: 'var(--st-watch-ink)' }}>{counts.watch} {sevLabel('watch', lang)}</span>
                  <span style={{ color: 'var(--st-moderate-ink)' }}>{counts.moderate} {sevLabel('moderate', lang)}</span>
                  <span style={{ color: 'var(--st-urgent-ink)' }}>{counts.urgent} {sevLabel('urgent', lang)}</span>
                </div>
              </div>
            </div>
          )}
          {open && detailDrawer}
        </article>
      ) : (
        <article className="pet-card pet-empty-card">
          <div className="pet-empty-ico"><Icon name="paw" /></div>
          <div className="pet-empty-title">{en ? 'No pet profile yet' : 'Belum ada profil pet'}</div>
          <p className="pet-empty-sub">{en ? 'Add a new pet profile to start monitoring appetite and thresholds.' : 'Tambahkan profil pet baru untuk mulai memantau nafsu makan dan threshold.'}</p>
        </article>
      )}

      {photoMenu && pet && (
        <Modal onClose={() => setPhotoMenu(false)}>
          <div className="confirm-dialog">
            <h3>{en ? `${pet.name}'s profile photo` : `Foto profil ${pet.name}`}</h3>
            <p className="confirm-dialog-lead">
              {pet.photo_url
                ? (en ? 'Choose to replace the current profile photo with a new image or remove it.' : 'Pilih untuk mengganti foto profil dengan gambar baru atau menghapus foto yang sekarang.')
                : (en ? 'Upload a new profile photo to display on the dashboard.' : 'Unggah foto profil baru untuk ditampilkan di dashboard.')}
            </p>
            <ul className="confirm-dialog-list">
              <li>{en ? 'Supported formats: JPG, PNG, or WebP (max 10 MB).' : 'Format didukung: JPG, PNG, atau WebP (maks 10 MB).'}</li>
              <li>{en ? 'Photos are automatically cropped square for balanced framing.' : 'Foto otomatis dipotong persegi agar proporsional.'}</li>
            </ul>
            <div className="modal-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setPhotoMenu(false)}>{en ? 'Cancel' : 'Batal'}</button>
              {pet.photo_url && (
                <button className="btn btn-danger" type="button" disabled={busy || photoBusy} onClick={async () => {
                  if (await run(() => removePetPhoto(deviceId), en ? 'Pet photo removed' : 'Foto pet dihapus')) setPhotoMenu(false);
                }}><Icon name="trash" />{busy ? (en ? 'Removing…' : 'Menghapus…') : (en ? 'Remove photo' : 'Hapus foto')}</button>
              )}
              <button className={`btn btn-primary ${photoBusy ? 'busy' : ''}`} type="button" disabled={busy || photoBusy} onClick={() => {
                setPhotoMenu(false);
                pickPhoto();
              }}><Icon name="camera" />{pet.photo_url ? (en ? 'Change photo' : 'Ganti foto') : (en ? 'Upload photo' : 'Unggah foto')}</button>
            </div>
          </div>
        </Modal>
      )}

      {addPetOpen && (
        <AddPetModal
          devices={devices}
          activeDeviceId={deviceId}
          lang={lang}
          onClose={() => setAddPetOpen(false)}
          onAdded={() => { setAddPetOpen(false); refresh(); toast(en ? 'New pet profile added' : 'Profil pet baru ditambahkan'); }}
        />
      )}

      {confirmRemove && pet && (
        <Modal onClose={() => setConfirmRemove(false)}>
          <div className="confirm-dialog">
            <h3>{en ? `Delete ${pet.name}'s profile?` : `Hapus profil ${pet.name}?`}</h3>
            <p className="confirm-dialog-lead">
              {en ? (
                <>This pet profile will be removed from device <b>{deviceName || 'connected'}</b>.</>
              ) : (
                <>Profil pet ini akan dihapus dari perangkat <b>{deviceName || 'terhubung'}</b>.</>
              )}
            </p>
            <ul className="confirm-dialog-list">
              <li>{en ? 'Profile photo, thresholds, and feeding history will be permanently deleted.' : 'Foto profil, threshold, dan riwayat makan akan dihapus permanen.'}</li>
              <li>{en ? 'The device remains linked to your account and can be reused for a new pet profile.' : 'Perangkat tetap terhubung ke akun dan bisa dipakai untuk profil pet baru.'}</li>
              <li>{en ? 'This action cannot be undone.' : 'Tindakan ini tidak dapat dibatalkan.'}</li>
            </ul>
            <div className="modal-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmRemove(false)}>{en ? 'Cancel' : 'Batal'}</button>
              <button className="btn btn-danger" type="button" disabled={busy} onClick={async () => {
                const warnings = [];
                const ok = await run(async () => {
                  const res = await deletePet(deviceId);
                  if (res && res.warnings && res.warnings.length) warnings.push(...res.warnings);
                }, en ? 'Pet profile deleted' : 'Profil pet dihapus');
                if (ok && warnings.length) toast(warnings.join(' '), 'alert');
                if (ok) { setConfirmRemove(false); setOpen(false); refresh(); }
              }}><Icon name="trash" />{busy ? (en ? 'Deleting…' : 'Menghapus…') : (en ? 'Yes, delete profile' : 'Ya, hapus profil')}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function AddPetModal({ devices = [], activeDeviceId, lang = 'id', onClose, onAdded }) {
  const en = lang === 'en';
  const [name, setName] = useState('');
  const [selectedDev, setSelectedDev] = useState('');
  const [available, setAvailable] = useState([]);
  const [loadingDevs, setLoadingDevs] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoadingDevs(true);
      const checks = await Promise.all(
        devices.map(async (d) => {
          try {
            const p = await getPet(d.id);
            const hasPet = !!(p && p.name && p.name.trim());
            return hasPet ? null : d;
          } catch {
            return d;
          }
        })
      );
      if (!alive) return;
      const free = checks.filter(Boolean);
      setAvailable(free);
      setSelectedDev(free.length ? String(free[0].id) : '');
      setLoadingDevs(false);
    })();
    return () => { alive = false; };
  }, [devices, activeDeviceId]);

  const onSubmit = async (e) => {
    e.preventDefault();
    const petName = name.trim();
    if (!petName) return setErr(en ? 'Pet name is required.' : 'Nama pet wajib diisi.');
    if (!selectedDev) return setErr(en ? 'No unassigned devices available.' : 'Tidak ada perangkat kosong yang tersedia.');
    setBusy(true);
    setErr('');
    try {
      await updatePet(Number(selectedDev), { name: petName });
      onAdded();
    } catch (ex) {
      setErr(ex.message || (en ? 'Failed to add new profile.' : 'Gagal menambahkan profil baru.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <div className="confirm-dialog add-pet-dialog">
        <h3>{en ? 'Add new profile' : 'Tambah profil baru'}</h3>
        <p className="confirm-dialog-lead">
          {en ? 'Select a paired device that is not yet assigned to another pet profile.' : 'Pilih perangkat terdaftar yang belum digunakan oleh profil pet lain.'}
        </p>
        <form className="form" onSubmit={onSubmit} noValidate>
          <div className="field">
            <label htmlFor="newPetName">{en ? 'Pet name' : 'Nama pet'}</label>
            <input className="input" id="newPetName" maxLength={40} placeholder={en ? 'e.g. Kopi' : 'mis. Kopi'} required
              value={name} onChange={(e) => { setName(e.target.value); setErr(''); }} />
          </div>
          <div className="field">
            <label htmlFor="newPetDev">{en ? 'Device' : 'Perangkat'}</label>
            <select className="input pet-select" id="newPetDev" value={selectedDev}
              disabled={loadingDevs || available.length === 0}
              onChange={(e) => { setSelectedDev(e.target.value); setErr(''); }}>
              {available.length === 0 ? (
                <option value="">{loadingDevs ? (en ? 'Loading devices…' : 'Memuat perangkat…') : (en ? 'No available devices' : 'Tidak ada perangkat tersedia')}</option>
              ) : (
                available.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)
              )}
            </select>
          </div>
          {err && <div className="tiny" style={{ color: 'var(--st-urgent-ink)' }}>{err}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>{en ? 'Cancel' : 'Batal'}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !name.trim() || !selectedDev}>
              <Icon name="plus" />{busy ? (en ? 'Adding…' : 'Menambahkan…') : (en ? 'Add profile' : 'Tambah profil')}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
